using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;

// The Steam directory callback thread owns the sockets and session state.
internal sealed class GameTransport : IDisposable
{
    internal interface IPackets
    {
        void Accept(ulong peer);
        void Close(ulong peer);
        int Route(ulong peer); // 0 pending/unavailable, 1 active direct, 2 relayed
        bool Send(ulong peer, byte[] packet, bool control);
        bool Read(byte[] buffer, out int length, out ulong peer);
    }

    sealed class SteamPackets : IPackets
    {
        const int Channel = 0x47424332;
        const string Library = "steam_api64.dll";
        readonly IntPtr net;

        [StructLayout(LayoutKind.Sequential)]
        struct Session
        {
            public byte active, connecting, error, relay;
            public int queuedBytes, queuedPackets;
            public uint remoteIp;
            public ushort remotePort;
        }

        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        static extern IntPtr SteamAPI_SteamNetworking_v006();
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        [return: MarshalAs(UnmanagedType.I1)]
        static extern bool SteamAPI_ISteamNetworking_AllowP2PPacketRelay(IntPtr net, [MarshalAs(UnmanagedType.I1)] bool allow);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        [return: MarshalAs(UnmanagedType.I1)]
        static extern bool SteamAPI_ISteamNetworking_GetP2PSessionState(IntPtr net, ulong peer, out Session state);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        [return: MarshalAs(UnmanagedType.I1)]
        static extern bool SteamAPI_ISteamNetworking_AcceptP2PSessionWithUser(IntPtr net, ulong peer);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        [return: MarshalAs(UnmanagedType.I1)]
        static extern bool SteamAPI_ISteamNetworking_CloseP2PChannelWithUser(IntPtr net, ulong peer, int channel);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        [return: MarshalAs(UnmanagedType.I1)]
        static extern bool SteamAPI_ISteamNetworking_SendP2PPacket(IntPtr net, ulong peer, byte[] data, uint size, int kind, int channel);
        [DllImport(Library, CallingConvention = CallingConvention.Cdecl)]
        [return: MarshalAs(UnmanagedType.I1)]
        static extern bool SteamAPI_ISteamNetworking_ReadP2PPacket(IntPtr net, [Out] byte[] buffer, uint capacity, out uint size, out ulong sender, int channel);

        public SteamPackets()
        {
            net = SteamAPI_SteamNetworking_v006();
            if (net == IntPtr.Zero || !SteamAPI_ISteamNetworking_AllowP2PPacketRelay(net, false))
                throw new InvalidOperationException("Steam 直连接口不可用。");
        }
        public void Accept(ulong peer) { SteamAPI_ISteamNetworking_AcceptP2PSessionWithUser(net, peer); }
        public void Close(ulong peer) { SteamAPI_ISteamNetworking_CloseP2PChannelWithUser(net, peer, Channel); }
        public int Route(ulong peer)
        {
            Session s;
            if (!SteamAPI_ISteamNetworking_GetP2PSessionState(net, peer, out s)) return 0;
            if (s.relay != 0) return 2;
            return s.active != 0 && s.error == 0 ? 1 : 0;
        }
        public bool Send(ulong peer, byte[] data, bool control)
        {
            return SteamAPI_ISteamNetworking_SendP2PPacket(net, peer, data, (uint)data.Length, control ? 0 : 1, Channel);
        }
        public bool Read(byte[] buffer, out int length, out ulong peer)
        {
            uint size;
            bool received = SteamAPI_ISteamNetworking_ReadP2PPacket(net, buffer, (uint)buffer.Length, out size, out peer, Channel);
            length = (int)size;
            return received;
        }
    }

    public const string Protocol = "gbt-coop-3";
    public const int MaxPlayers = 16;
    const int Header = 36, AckOffset = 48, AckSize = 16;
    const int VehicleOffset = AckOffset + (MaxPlayers-1)*AckSize;
    const int CombatOffset = VehicleOffset+56, EnemyOffset = CombatOffset+40;
    internal const int RecipientOffset = EnemyOffset+48;
    const int HostHitsOffset = RecipientOffset+8, HitSize = 24;
    internal const int SnapshotSize = HostHitsOffset+8*HitSize;
    const int Hello = 1, Ack = 2, Data = 3, Departed = 4;
    const int HeartbeatMs = 1000, ExpireMs = 6500, GameTimeoutMs = 5000;

    struct Applied
    {
        public uint Session, Sequence;
    }

    sealed class GameStream
    {
        readonly uint[] serials = new uint[128];
        readonly long[] times = new long[128];
        readonly Dictionary<ulong,Applied> applied = new Dictionary<ulong,Applied>();
        readonly HashSet<uint> retired = new HashSet<uint>();
        uint session, last;
        int slot;
        long updated = -GameTimeoutMs;
        long quotaStart;
        int received;
        public uint Session { get { return session; } }
        public uint Last { get { return last; } }

        public void ClearEvidence()
        {
            updated = -GameTimeoutMs;
            applied.Clear();
            Array.Clear(serials, 0, serials.Length);
        }

        // Report a pair only after each game acknowledged a still-recent sample
        // actually observed from the other authenticated player in this room.
        public bool Acknowledges(ulong target, GameStream other, long now)
        {
            Applied ack;
            if (now-updated >= GameTimeoutMs || !applied.TryGetValue(target,out ack) || ack.Session != other.session)
                return false;
            int index = Array.IndexOf(other.serials,ack.Sequence);
            return index >= 0 && now-other.times[index] < GameTimeoutMs;
        }

        public bool Accept(byte[] b, int offset, long now)
        {
            if (now-quotaStart >= 1000) { quotaStart = now; received = 0; }
            if (received >= 40) return false;
            uint serial = BitConverter.ToUInt32(b,offset+8), epoch = BitConverter.ToUInt32(b,offset+12);
            if (epoch != session)
            {
                if (retired.Contains(epoch) || retired.Count >= 256) return false;
                if (session != 0) retired.Add(session);
                Array.Clear(serials,0,serials.Length);
                session = epoch;
                last = 0;
            }
            if (last != 0 && unchecked((int)(serial-last)) <= 0) return false;
            last = serial;
            received++;
            applied.Clear();
            if (b[offset+7] == 0)
            {
                Array.Clear(serials,0,serials.Length);
                updated = -GameTimeoutMs;
                return true;
            }
            updated = now;
            serials[slot] = serial; times[slot] = now; slot = (slot+1)%serials.Length;
            for (int pos=offset+AckOffset; pos<offset+VehicleOffset; pos+=AckSize)
            {
                ulong id = Read64(b,pos);
                if (id != 0) applied[id] = new Applied {
                    Session = BitConverter.ToUInt32(b,pos+8), Sequence = BitConverter.ToUInt32(b,pos+12)
                };
            }
            return true;
        }
    }

    sealed class Peer
    {
        public ulong Id, Nonce;
        public uint Challenge, PreviousChallenge;
        public long JoinedAt, SentAt = -1, PreviousSentAt = -1, HelloAt = -1, AckAt = -1;
        public int? Latency;
        public int Route;
        public bool Ready(long now)
        {
            return Route == 1 && HelloAt >= 0 && AckAt >= 0 && now-HelloAt < ExpireMs && now-AckAt < ExpireMs;
        }
        public void Invalidate() { AckAt = HelloAt = -1; Latency = null; }
    }

    readonly IPackets packets;
    readonly Stopwatch clock = Stopwatch.StartNew();
    readonly Dictionary<ulong,Peer> peers = new Dictionary<ulong,Peer>(); // Direct edges of the star.
    readonly Dictionary<ulong,GameStream> streams = new Dictionary<ulong,GameStream>(); // Every lobby member.
    readonly Dictionary<ulong,GameStream> recentlyLeft = new Dictionary<ulong,GameStream>();
    readonly Queue<ulong> departureOrder = new Queue<ulong>();
    readonly byte[] incoming = new byte[1024*1024], localFrame = new byte[SnapshotSize+1];
    readonly RandomNumberGenerator random = RandomNumberGenerator.Create();
    Socket gameSocket;
    EndPoint game;
    ulong lobby, self, owner, fingerprint, nonce;
    int port;
    bool hostReady;
    long lastLocal;
    bool Host { get { return self == owner; } }

    public GameTransport() : this(new SteamPackets()) { }
    internal GameTransport(IPackets packets) { this.packets = packets; }

    public void Configure(ulong roomId, ulong ownId, ulong ownerId, int localGamePort, string version, IEnumerable<ulong> currentLobbyMembers)
    {
        var members = new HashSet<ulong>(currentLobbyMembers ?? Enumerable.Empty<ulong>());
        if (roomId == 0 || members.Contains(0) || members.Count > MaxPlayers || !members.Contains(ownId) ||
            !members.Contains(ownerId) || version != Protocol || (ownId == ownerId && (localGamePort < 1 || localGamePort > 65535)))
        {
            Reset();
            return;
        }
        if (roomId != lobby || ownId != self || ownerId != owner || localGamePort != port)
        {
            Reset();
            lobby=roomId; self=ownId; owner=ownerId; port=localGamePort;
            using (var sha=SHA256.Create())
                fingerprint = Read64(sha.ComputeHash(Encoding.UTF8.GetBytes("GBT/Standalone/SteamUDP/"+Protocol)),0);
            var seed=new byte[8]; random.GetBytes(seed); nonce=Read64(seed,0)|1UL;
            try
            {
                gameSocket = BindBridge();
                if (Host && ((IPEndPoint)gameSocket.LocalEndPoint).Port == port)
                {
                    using (var reserved=gameSocket) gameSocket=BindBridge();
                }
                if (Host) game=new IPEndPoint(IPAddress.Loopback,port);
            }
            catch { Reset(); throw; }
        }
        foreach (ulong id in streams.Keys.Where(id=>!members.Contains(id)).ToArray())
        {
            if (Host) PublishDeparture(id);
            SendGameLeave(id);
            streams[id].ClearEvidence();
            if (!recentlyLeft.ContainsKey(id)) departureOrder.Enqueue(id);
            recentlyLeft[id] = streams[id];
            if (departureOrder.Count > 64) recentlyLeft.Remove(departureOrder.Dequeue());
            streams.Remove(id);
        }
        foreach (ulong id in members)
        {
            if (streams.ContainsKey(id)) continue;
            // Retain the sequence watermark of a recently departed member: late
            // packets queued before a quick rejoin cannot recreate the old actor.
            GameStream stream;
            streams[id] = recentlyLeft.TryGetValue(id,out stream) ? stream : new GameStream();
        }

        var neighbors = Host ? new HashSet<ulong>(members) : new HashSet<ulong> {owner};
        neighbors.Remove(self);
        foreach (ulong id in peers.Keys.Where(id=>!neighbors.Contains(id)).ToArray())
        {
            packets.Close(id);
            peers.Remove(id);
        }
        foreach (ulong id in neighbors)
        {
            if (peers.ContainsKey(id)) continue;
            var seed=new byte[4]; random.GetBytes(seed);
            peers.Add(id,new Peer {Id=id, JoinedAt=clock.ElapsedMilliseconds, Challenge=BitConverter.ToUInt32(seed,0)});
        }
    }

    static Socket BindBridge()
    {
        var s=new Socket(AddressFamily.InterNetwork,SocketType.Dgram,ProtocolType.Udp);
        try
        {
            s.ExclusiveAddressUse=true;
            s.ReceiveBufferSize=128*1024;
            s.Bind(new IPEndPoint(IPAddress.Loopback,0));
            s.Blocking=false;
            return s;
        }
        catch { s.Dispose(); throw; }
    }

    public void OnSessionRequest(ulong peer) { if (peers.ContainsKey(peer)) packets.Accept(peer); }
    public void SetHostReady(bool ready)
    {
        if (!Host || hostReady == ready) return;
        hostReady=ready;
        if (!ready && streams.ContainsKey(self))
        {
            PublishDeparture(self);
            streams[self].ClearEvidence();
        }
    }

    public bool IsDirect(ulong id)
    {
        Peer p; return peers.TryGetValue(id,out p) && p.Ready(clock.ElapsedMilliseconds);
    }
    public int? Latency(ulong id) { return IsDirect(id) ? peers[id].Latency : null; }
    public bool GameConnected(ulong id)
    {
        if (id == self || (Host && !hostReady) || !IsDirect(Host ? id : owner)) return false;
        GameStream local,remote;
        if (!streams.TryGetValue(self,out local) || !streams.TryGetValue(id,out remote)) return false;
        long now=clock.ElapsedMilliseconds;
        return local.Acknowledges(id,remote,now) && remote.Acknowledges(self,local,now);
    }
    public bool InGameSession { get { return streams.Keys.Any(GameConnected); } }
    public string GameAddress { get { return !Host && gameSocket!=null ? gameSocket.LocalEndPoint.ToString() : null; } }
    public string Status
    {
        get
        {
            if (lobby==0) return "";
            if (Host && peers.Count==0) return "等待好友加入";
            int n=peers.Keys.Count(IsDirect);
            if (n>0) return Host ? "已直连 "+n+"/"+peers.Count+" 位玩家" : "已与房主直连";
            if (peers.Values.Any(p=>p.Route==2)) return "Steam 报告中继路径，已暂停该连接";
            if (peers.Values.Any(p=>clock.ElapsedMilliseconds-p.JoinedAt>25000))
                return "尚未建立直连，请确认 Steam 在线并检查网络。启动器仍在重试。";
            return "正在尝试 Steam 直连";
        }
    }

    static ulong Read64(byte[] b,int offset) { return BitConverter.ToUInt64(b,offset); }
    static void Write64(byte[] b,int offset,ulong n) { Buffer.BlockCopy(BitConverter.GetBytes(n),0,b,offset,8); }
    static bool Zero(byte[] data, int start, int end)
    {
        for (int i=start; i<end; i++) if (data[i]!=0) return false;
        return true;
    }

    static bool Within(byte[] b,int offset,float bound)
    {
        return Math.Abs(BitConverter.ToSingle(b,offset))<=bound;
    }

    static bool ValidVehicle(byte[] b,int v,uint session,ulong author)
    {
        int mode=b[v+48], seat=(sbyte)b[v+49];
        if (mode==0) return Zero(b,v,v+56);
        uint driverSession=BitConverter.ToUInt32(b,v+16);
        if (!Zero(b,v+50,v+56) || driverSession==0 || BitConverter.ToUInt32(b,v+20)==0) return false;
        ulong owner=Read64(b,v), model=Read64(b,v+8);
        if (mode==2) return owner!=0 && owner!=author && model==0 && seat>=0 && seat<15 && Zero(b,v+24,v+48);
        if (mode!=1 || owner!=0 || model==0 || driverSession!=session || seat!=-1) return false;
        for (int i=24; i<48; i+=4)
            if (!Within(b,v+i,i<36 ? 100000f : 360f)) return false;
        return true;
    }

    static bool ValidCombat(byte[] b,int c,ulong author)
    {
        uint flags=BitConverter.ToUInt32(b,c+8);
        if (flags==0) return Zero(b,c,c+40);
        if ((flags & ~31u)!=0 || (flags & 1)==0 || BitConverter.ToUInt32(b,c+4)>65535) return false;
        if (BitConverter.ToUInt32(b,c+12)==0)
            return (flags & 24)==0 && Zero(b,c+16,c+40);
        ulong target=Read64(b,c+16);
        if (((flags & 8)!=0 ? target==0 : target==author) || BitConverter.ToUInt32(b,c+36)==0) return false;
        float x=BitConverter.ToSingle(b,c+24), y=BitConverter.ToSingle(b,c+28), z=BitConverter.ToSingle(b,c+32);
        float length=x*x+y*y+z*z;
        return length>=.98f && length<=1.02f;
    }

    static bool ValidGameplay(byte[] b,int offset,ulong author,bool host)
    {
        uint session=BitConverter.ToUInt32(b,offset+12);
        if (b[offset+7]==0) return Zero(b,offset+VehicleOffset,offset+SnapshotSize);
        if (!ValidVehicle(b,offset+VehicleOffset,session,author) || !ValidCombat(b,offset+CombatOffset,author)) return false;
        for (int p=offset+HostHitsOffset; p<offset+SnapshotSize; p+=HitSize)
        {
            ulong enemy=Read64(b,p), victim=Read64(b,p+8);
            if (enemy==0 && Zero(b,p+8,p+HitSize)) continue;
            if (!host || (uint)(enemy>>32)!=session || (uint)enemy==0 || victim==0 || victim==author ||
                BitConverter.ToUInt32(b,p+16)==0 || BitConverter.ToUInt32(b,p+20)==0) return false;
        }
        int e=offset+EnemyOffset;
        ulong key=Read64(b,e);
        if (key==0) return Zero(b,e,e+48);
        uint flags=BitConverter.ToUInt32(b,e+36);
        return host && (uint)(key>>32)==session && (uint)key!=0 && Read64(b,e+8)!=0 &&
            Within(b,e+16,100000f) && Within(b,e+20,100000f) && Within(b,e+24,100000f) && Within(b,e+28,7f) &&
            BitConverter.ToUInt32(b,e+32)<=65535 && (flags==1 || flags==3) && BitConverter.ToUInt32(b,e+44)==0;
    }

    bool ValidSnapshot(byte[] b,int offset,ulong author,bool host,bool local)
    {
        if (b[offset]!='G' || b[offset+1]!='B' || b[offset+2]!='T' || b[offset+3]!='3' || b[offset+4]!=3 ||
            b[offset+5]!=1 || b[offset+6]!=(host ? 1 : 2) || b[offset+7]>1 ||
            BitConverter.ToUInt32(b,offset+8)==0 || BitConverter.ToUInt32(b,offset+12)==0 ||
            (b[offset+7]==1)!=(Read64(b,offset+16)!=0) || Read64(b,offset+40)!=(local?0:author)) return false;
        if (Read64(b,offset+RecipientOffset)!=0 || !ValidGameplay(b,offset,author,host)) return false;
        for (int i=24;i<=36;i+=4)
        {
            float f=BitConverter.ToSingle(b,offset+i);
            if (!(Math.Abs(f)<=(i==36?7f:100000f)) || (b[offset+7]==0 && f!=0)) return false;
        }
        for (int pos=offset+AckOffset;pos<offset+VehicleOffset;pos+=AckSize)
        {
            ulong target=Read64(b,pos);
            uint sid=BitConverter.ToUInt32(b,pos+8), seq=BitConverter.ToUInt32(b,pos+12);
            if (target==0) { if (sid!=0 || seq!=0) return false; continue; }
            if (b[offset+7]==0 || target==author || sid==0 || seq==0) return false;
            for (int prev=offset+AckOffset;prev<pos;prev+=AckSize) if (Read64(b,prev)==target) return false;
        }
        return true;
    }
    byte[] Packet(int type,uint seq,int payload)
    {
        var b=new byte[Header+payload];
        b[0]=(byte)'G'; b[1]=(byte)'B'; b[2]=3; b[3]=(byte)type;
        Write64(b,4,lobby); Write64(b,12,fingerprint); Write64(b,20,nonce);
        Buffer.BlockCopy(BitConverter.GetBytes(seq),0,b,28,4);
        b[32]=(byte)payload; b[33]=(byte)(payload>>8);
        return b;
    }

    public void Pump()
    {
        if (lobby==0) return;
        long now=clock.ElapsedMilliseconds;
        foreach (Peer p in peers.Values)
        {
            p.Route=packets.Route(p.Id);
            if (p.AckAt>=0 && (p.Route!=1 || now-p.AckAt>=ExpireMs || now-p.HelloAt>=ExpireMs))
            {
                p.Invalidate();
                LoseDirectPeer(p.Id);
            }
            if (p.SentAt<0 || now-p.SentAt>=HeartbeatMs)
            {
                p.PreviousChallenge=p.Challenge; p.PreviousSentAt=p.SentAt;
                p.Challenge++; p.SentAt=now;
                if (p.Route!=2) packets.Send(p.Id,Packet(Hello,p.Challenge,0),true);
            }
        }
        int size; ulong sender;
        for (int i=0;i<512 && packets.Read(incoming,out size,out sender);i++)
        {
            Peer p;
            if (peers.TryGetValue(sender,out p) && size>=Header && size<=Header+SnapshotSize && p.Route==1)
                Receive(p,size,now);
        }
        ForwardGame(now);
    }

    void Receive(Peer p,int length,long now)
    {
        if (incoming[0]!='G' || incoming[1]!='B' || incoming[2]!=3 || Read64(incoming,4)!=lobby ||
            Read64(incoming,12)!=fingerprint || incoming[34]!=0 || incoming[35]!=0) return;
        ulong epoch=Read64(incoming,20);
        uint serial=BitConverter.ToUInt32(incoming,28);
        int size=BitConverter.ToUInt16(incoming,32), kind=incoming[3];
        if (length!=Header+size || epoch==0) return;
        if (kind==Hello && size==0)
        {
            if (p.Nonce!=epoch)
            {
                if(p.Nonce!=0) LoseDirectPeer(p.Id);
                p.Invalidate(); p.Nonce=epoch;
            }
            p.HelloAt=now; packets.Send(p.Id,Packet(Ack,serial,0),true); return;
        }
        if (p.Nonce!=epoch) return;
        if (kind==Ack && size==0)
        {
            long start=serial==p.Challenge?p.SentAt:serial==p.PreviousChallenge?p.PreviousSentAt:-1;
            if (start>=0 && now-start<ExpireMs) {p.AckAt=now; p.Latency=(int)(now-start);}
            return;
        }
        if (!p.Ready(now) || packets.Route(p.Id)!=1) return;
        if (kind==Departed && size==16 && !Host)
        {
            ulong gone=Read64(incoming,Header);
            uint session=BitConverter.ToUInt32(incoming,Header+8), last=BitConverter.ToUInt32(incoming,Header+12);
            GameStream streamAtLeave;
            if (gone!=self && streams.TryGetValue(gone,out streamAtLeave) && streamAtLeave.Session==session &&
                unchecked((int)(last-streamAtLeave.Last))>=0) ResetPlayer(gone);
            return;
        }
        if(kind!=Data || size!=SnapshotSize) return;
        ulong author=Read64(incoming,Header+40);
        GameStream stream;
        // Guests submit only their own sample. Only the authenticated room owner
        // distributes other members' samples to a guest. Self echoes are discarded.
        if (author==self || (Host && author!=p.Id) || !streams.TryGetValue(author,out stream) ||
            !ValidSnapshot(incoming,Header,author,author==owner,false)) return;
        uint oldSession=stream.Session;
        if (!stream.Accept(incoming,Header,now)) return;
        // A member can restart the game without leaving the Steam lobby. Discard that
        // process's seats, actors and pending combat events before delivering its successor.
        if (oldSession!=0 && oldSession!=stream.Session) SendGameLeave(author);
        if (Host) Distribute(incoming,Header,author);
        Deliver(incoming,Header,SnapshotSize);
    }

    void ForwardGame(long now)
    {
        for (int i=0;i<32 && gameSocket.Poll(0,SelectMode.SelectRead);i++)
        {
            EndPoint sender=new IPEndPoint(IPAddress.Any,0);
            int bytes;
            try { bytes=gameSocket.ReceiveFrom(localFrame,ref sender); }
            catch(SocketException) { break; }
            if (bytes!=SnapshotSize || (Host && !hostReady) || !IPAddress.Loopback.Equals(((IPEndPoint)sender).Address) ||
                !ValidSnapshot(localFrame,0,self,Host,true)) continue;
            if (!sender.Equals(game))
            {
                if (Host || (game!=null && now-lastLocal<GameTimeoutMs)) continue;
                game=sender; streams[self]=new GameStream();
            }
            if (!streams[self].Accept(localFrame,0,now)) continue;
            lastLocal=now;
            Write64(localFrame,40,self);
            Distribute(localFrame,0,self);
        }
    }

    void Distribute(byte[] frame,int offset,ulong author)
    {
        var datagram=Packet(Data,0,SnapshotSize);
        Buffer.BlockCopy(frame,offset,datagram,Header,SnapshotSize);
        long now=clock.ElapsedMilliseconds;
        foreach(var p in peers.Values)
            if (p.Id!=author && p.Ready(now) && packets.Route(p.Id)==1)
                packets.Send(p.Id,datagram,false);
    }
    void Deliver(byte[] b,int offset,int length)
    {
        if (game==null || (Host && !hostReady)) return;
        // Distribute() always runs first. Never let local identity leak back onto a Steam edge.
        Write64(b,offset+RecipientOffset,self);
        try { gameSocket.SendTo(b,offset,length,SocketFlags.None,game); }
        catch(SocketException) { /* The game may be starting or have just stopped. */ }
        finally { Write64(b,offset+RecipientOffset,0); }
    }
    void SendGameLeave(ulong id)
    {
        if(game==null) return;
        var frame=new byte[SnapshotSize];
        frame[0]=(byte)'G'; frame[1]=(byte)'B'; frame[2]=(byte)'T'; frame[3]=(byte)'3';
        frame[4]=3; frame[5]=2;
        Write64(frame,40,id);
        Deliver(frame,0,frame.Length);
    }
    void PublishDeparture(ulong id)
    {
        GameStream old;
        if (!streams.TryGetValue(id,out old) || old.Session==0) return;
        byte[] b=Packet(Departed,0,16); Write64(b,Header,id);
        Buffer.BlockCopy(BitConverter.GetBytes(old.Session),0,b,Header+8,4);
        Buffer.BlockCopy(BitConverter.GetBytes(old.Last),0,b,Header+12,4);
        foreach(var peer in peers.Values)
            if (peer.Id!=id && peer.Ready(clock.ElapsedMilliseconds) && packets.Route(peer.Id)==1)
                packets.Send(peer.Id,b,true);
    }
    void ResetPlayer(ulong id)
    {
        streams[id].ClearEvidence(); SendGameLeave(id);
    }
    void LoseDirectPeer(ulong id)
    {
        if (Host) { PublishDeparture(id); ResetPlayer(id); }
        else foreach (ulong remote in streams.Keys.Where(x=>x!=self).ToArray()) ResetPlayer(remote);
    }
    public void Reset()
    {
        foreach (ulong id in streams.Keys.Where(x=>x!=self).ToArray()) SendGameLeave(id);
        streams.Clear();
        recentlyLeft.Clear(); departureOrder.Clear();
        foreach(ulong id in peers.Keys) packets.Close(id);
        peers.Clear();
        if(gameSocket!=null) gameSocket.Dispose();
        gameSocket=null; game=null; lobby=self=owner=nonce=0; port=0; lastLocal=0; hostReady=false;
    }
    public void Dispose() { Reset(); random.Dispose(); }
}
