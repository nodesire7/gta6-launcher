using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Net.Sockets;

// Compile with steam/GameTransport.cs using the same .NET Framework x64 compiler.
internal static class GameTransportTest
{
    const ulong Room = 4411, Host = 1;

    sealed class Frame
    {
        public ulong From;
        public byte[] Data;
    }
    sealed class Wire : GameTransport.IPackets
    {
        readonly ulong own;
        readonly Dictionary<ulong, Wire> peers;
        public readonly List<Frame> Queue = new List<Frame>();
        public readonly List<ulong> Accepted = new List<ulong>();
        public int Path = 1;
        public int CountData;
        public byte[] LastData;
        public byte[] LastLeave;
        public readonly HashSet<ulong> SentTo = new HashSet<ulong>();
        public Wire(ulong own, Dictionary<ulong, Wire> peers)
        {
            this.own = own; this.peers = peers; peers[own] = this;
        }
        public void Accept(ulong id) { Accepted.Add(id); }
        public int Route(ulong id) { return Path; }
        public void Close(ulong id) { }
        public bool Send(ulong id, byte[] bytes, bool control)
        {
            SentTo.Add(id);
            if (bytes[3] == 4) LastLeave=bytes;
            if (bytes[3] == 3)
            {
                LastData=bytes; CountData++;
            }
            Wire target;
            if (peers.TryGetValue(id, out target))
                target.Queue.Add(new Frame { From = own, Data = bytes });
            return true;
        }
        public bool Read(byte[] buffer, out int size, out ulong from)
        {
            size = 0; from = 0;
            if (Queue.Count == 0) return false;
            var first = Queue[0]; Queue.RemoveAt(0);
            size = first.Data.Length; from = first.From;
            Buffer.BlockCopy(first.Data, 0, buffer, 0, size);
            return true;
        }
    }

    static void Check(bool ok, string condition)
    {
        if (!ok) throw new Exception(condition);
    }
    static IPEndPoint Endpoint(string address)
    {
        return new IPEndPoint(IPAddress.Loopback,int.Parse(address.Split(':').Last()));
    }
    sealed class Cluster : IDisposable
    {
        public readonly Dictionary<ulong,Wire> wires=new Dictionary<ulong,Wire>();
        public readonly Dictionary<ulong,GameTransport> nodes=new Dictionary<ulong,GameTransport>();
        readonly int hostPort;
        public Cluster(int port,int count)
        {
            Check(count>=2 && count<=16,"invalid fixture size");
            hostPort=port;
            for (ulong i=1;i<=(ulong)count;i++) AddNode(i);
            Sync();
            nodes[Host].SetHostReady(true);
        }
        void AddNode(ulong id) {nodes.Add(id,new GameTransport(new Wire(id,wires)));}
        public void Add(ulong id) {AddNode(id); Sync();}
        public void Remove(ulong id)
        {
            nodes[id].Dispose(); nodes.Remove(id); wires.Remove(id); Sync();
        }
        void Sync()
        {
            var members=nodes.Keys.ToArray();
            foreach(var pair in nodes) pair.Value.Configure(Room,pair.Key,Host,pair.Key==Host?hostPort:0,GameTransport.Protocol,members);
        }
        public void Pump()
        {
            for(int cycle=0;cycle<3;cycle++) foreach(var n in nodes.Values) n.Pump();
        }
        public bool Synced() {return nodes.Count>1 && nodes.All(p=>nodes.Keys.Where(id=>id!=p.Key).All(p.Value.GameConnected));}
        public void Dispose() {foreach(var bridge in nodes.Values) bridge.Dispose();}
    }

    static void Output(string line) {Console.WriteLine(line); Console.Out.Flush();}
    static void Bridge(int port,int count)
    {
        using(var c=new Cluster(port,count))
        {
            var commands=new System.Collections.Concurrent.ConcurrentQueue<string>();
            var input=new System.Threading.Thread(()=>{
                string line;
                while((line=Console.ReadLine())!=null && line!="STOP") commands.Enqueue(line);
                commands.Enqueue("STOP");
            }) {IsBackground=true};
            input.Start();
            Output("GBT_BRIDGE "+String.Join(" ",c.nodes.OrderBy(x=>x.Key).Skip(1).Select(x=>x.Value.GameAddress)));
            bool connected=false;
            var timer=System.Diagnostics.Stopwatch.StartNew();
            while(timer.ElapsedMilliseconds<180000)
            {
                string cmd;
                while(commands.TryDequeue(out cmd))
                {
                    if(cmd=="STOP") return;
                    var part=cmd.Split(' '); ulong id, other;
                    if (part.Length==3 && part[0]=="PAIR" && ulong.TryParse(part[1],out id) &&
                        ulong.TryParse(part[2],out other) && c.nodes.ContainsKey(id) && c.nodes.ContainsKey(other))
                    {
                        bool live=c.nodes[id].GameConnected(other) && c.nodes[other].GameConnected(id);
                        Output("GBT_PAIR "+id+" "+other+" "+(live?"true":"false"));
                        continue;
                    }
                    if(part.Length!=2 || !ulong.TryParse(part[1],out id) || id<2 || id>(ulong)count) continue;
                    if(part[0]=="REMOVE" && c.nodes.ContainsKey(id))
                    {
                        c.Remove(id);
                        Output("GBT_REMOVED "+id);
                    }
                    else if(part[0]=="REJOIN" && !c.nodes.ContainsKey(id))
                    {
                        c.Add(id);
                        Output("GBT_REJOINED "+id+" "+c.nodes[id].GameAddress);
                    }
                }
                c.Pump();
                bool active=c.Synced();
                if(active!=connected) {Output("GBT_GAME_CONNECTED "+(active?"true":"false")); connected=active;}
                System.Threading.Thread.Sleep(3);
            }
        }
    }

    sealed class Player : IDisposable
    {
        public readonly ulong Id;
        public uint Session { get; private set; }
        public readonly UdpClient Socket;
        public readonly Dictionary<ulong,uint[]> Seen=new Dictionary<ulong,uint[]>();
        public readonly HashSet<ulong> Removed=new HashSet<ulong>();
        IPEndPoint destination;
        uint serial;
        public Player(ulong id, uint session, UdpClient socket=null)
        {
            Id=id; Session=session; Socket=socket??new UdpClient(new IPEndPoint(IPAddress.Loopback,0));
            Socket.Client.ReceiveBufferSize=256*1024;
        }
        public void Attach(GameTransport bridge) {destination=Endpoint(bridge.GameAddress);}
        public void Restart(uint nextSession) {Session=nextSession; serial=0; Seen.Clear();}
        public byte[] Snapshot()
        {
            var s=new byte[GameTransport.SnapshotSize]; s[0]=71;s[1]=66;s[2]=84;s[3]=51;s[4]=3;s[5]=1;s[6]=(byte)(Id==Host?1:2);s[7]=1;
            Put(s,8,BitConverter.GetBytes(++serial));Put(s,12,BitConverter.GetBytes(Session));
            Put(s,16,BitConverter.GetBytes(0x100000001UL+Id)); Put(s,24,BitConverter.GetBytes((float)Id));
            int pos=48;
            foreach(var p in Seen)
            {
                Put(s,pos,BitConverter.GetBytes(p.Key));Put(s,pos+8,BitConverter.GetBytes(p.Value[0]));Put(s,pos+12,BitConverter.GetBytes(p.Value[1]));
                pos+=16;
            }
            return s;
        }
        public void Send(byte[] frame) {if(destination!=null) Socket.Send(frame,frame.Length,destination);}
        public void Read()
        {
            while(Socket.Client.Poll(0,SelectMode.SelectRead))
            {
                IPEndPoint from=null;
                byte[] s=Socket.Receive(ref from);
                Check(s.Length==GameTransport.SnapshotSize && s[3]==51 && s[4]==3 && BitConverter.ToUInt64(s,GameTransport.RecipientOffset)==Id,"expected addressed v3 snapshot");
                ulong source=BitConverter.ToUInt64(s,40);
                Check(source!=Id && source!=0,"unexpected self echo");
                destination=from;
                if(s[5]==2) { Seen.Remove(source); Removed.Add(source); continue; }
                Check(s[5]==1 && BitConverter.ToSingle(s,24)==source && BitConverter.ToUInt64(s,16)==0x100000001UL+source,"incorrect source association");
                Seen[source]=new[]{BitConverter.ToUInt32(s,12),BitConverter.ToUInt32(s,8)};
            }
        }
        public void Dispose() {Socket.Close();}
    }
    static void Put(byte[] b,int i,byte[] data) {Array.Copy(data,0,b,i,data.Length);}
    static void CheckGameplayFrames(Cluster c, Dictionary<ulong,Player> players)
    {
        const int vehicle = 288, combat = 344, enemy = 384, recipient = 432;
        var driver = players[16];
        Action<byte[]> setDriver = b => {
            Put(b,vehicle+8,BitConverter.GetBytes(0x100000002UL));
            Put(b,vehicle+16,BitConverter.GetBytes(driver.Session));
            Put(b,vehicle+20,BitConverter.GetBytes(1u));
            b[vehicle+48]=1; b[vehicle+49]=255;
        };
        Action<byte[],uint> setEnemy = (b,session) => {
            Put(b,enemy,BitConverter.GetBytes(((ulong)session<<32)|1));
            Put(b,enemy+8,BitConverter.GetBytes(0x100000003UL));
            Put(b,enemy+32,BitConverter.GetBytes(100u));
            Put(b,enemy+36,BitConverter.GetBytes(1u));
        };
        Action<byte[],uint> setHostHit = (b,session) => {
            int hit=recipient+8;
            Put(b,hit,BitConverter.GetBytes(((ulong)session<<32)|9));
            Put(b,hit+8,BitConverter.GetBytes(2UL));
            Put(b,hit+16,BitConverter.GetBytes(1u));
            Put(b,hit+20,BitConverter.GetBytes(19u));
        };
        var valid=driver.Snapshot(); setDriver(valid);
        Put(valid,combat+4,BitConverter.GetBytes(100u));
        Put(valid,combat+8,BitConverter.GetBytes(1u));
        int before=c.wires[Host].CountData;
        driver.Send(valid); c.Pump();
        Check(c.wires[Host].CountData==before+14,"driver and combat snapshot did not reach all other guests");
        var edge=c.wires[16].LastData;
        Check(BitConverter.ToUInt64(edge,36+recipient)==0,"recipient found on Steam edge");
        before=c.wires[Host].CountData;
        foreach (Action<byte[]> corrupt in new Action<byte[]>[] {
            b=>Put(b,vehicle+24,BitConverter.GetBytes(float.NaN)),
            b=>Put(b,vehicle+16,BitConverter.GetBytes(driver.Session+1)),
            b=>b[vehicle+49]=0, b=>b[vehicle+48]=2,
            b=>setEnemy(b,driver.Session), b=>setHostHit(b,driver.Session),
            b=>Put(b,recipient,BitConverter.GetBytes(2UL)),
            b=>Put(b,combat+8,BitConverter.GetBytes(127u))
        })
        {
            var bad=driver.Snapshot(); setDriver(bad); corrupt(bad);
            int localSent=c.wires[16].CountData;
            driver.Send(bad); c.Pump();
            Check(c.wires[16].CountData==localSent,"invalid local gameplay escaped onto Steam");
            var fromWire=(byte[])edge.Clone();
            Put(bad,40,BitConverter.GetBytes(driver.Id)); Put(fromWire,36,bad);
            c.wires[Host].Queue.Add(new Frame{From=driver.Id,Data=fromWire}); c.Pump();
            Check(c.wires[Host].CountData==before,"invalid gameplay forwarded by host");
        }
        var host=players[Host];
        foreach(Action<byte[]> corrupt in new Action<byte[]>[] {
            b=>Put(b,recipient+16,BitConverter.GetBytes(Host)),
            b=>Put(b,recipient+24,BitConverter.GetBytes(0u)),
            b=>Put(b,recipient+28,BitConverter.GetBytes(0u))
        })
        {
            var bad=host.Snapshot(); setHostHit(bad,host.Session); corrupt(bad);
            host.Send(bad); c.Pump();
            Check(c.wires[Host].CountData==before,"invalid NPC damage entered Steam");
        }
        var sample=host.Snapshot(); setEnemy(sample,host.Session); setHostHit(sample,host.Session);
        host.Send(sample); c.Pump();
        Check(c.wires[Host].CountData==before+15,"host NPC frame refused");
        foreach(var player in players.Values) player.Read();
        Console.WriteLine("PASS v3 vehicle/combat frames, host NPC authority, recipient only on final UDP hop");
    }
    static void Tick(Cluster c,Dictionary<ulong,Player> players,int rounds)
    {
        for(int i=0;i<rounds;i++)
        {
            foreach(var p in players.Values) p.Send(p.Snapshot());
            c.Pump();
            foreach(var p in players.Values) p.Read();
        }
    }

    static void Run()
    {
        var players=new Dictionary<ulong,Player>();
        var host=new Player(Host,777);
        players[Host]=host;
        int port=((IPEndPoint)host.Socket.Client.LocalEndPoint).Port;
        try
        {
            using(var c=new Cluster(port,16))
            {
                foreach(var n in c.nodes.Where(p=>p.Key!=Host))
                {
                    var p=new Player(n.Key,1000+(uint)n.Key); players.Add(n.Key,p); p.Attach(n.Value);
                }
                c.Pump();
                // A room can be joined without the host starting the game.
                c.nodes[Host].SetHostReady(false);
                Tick(c,players,4);
                Check(players[Host].Seen.Count==0 && !c.nodes[Host].InGameSession,"host game readiness gate");
                c.nodes[Host].SetHostReady(true);
                Tick(c,players,6);
                Check(c.Synced() && players.Values.All(p=>p.Seen.Count==15),"all 16 games need 15 reciprocal applied acknowledgements");
                Check(c.wires.Where(w=>w.Key!=Host).All(w=>w.Value.SentTo.SetEquals(new[]{Host})),"only host has multiple Steam edges");
                Check(!c.nodes[2].Latency(3).HasValue && c.nodes[Host].Latency(2).HasValue,"RTT must use an actual edge");
                Console.WriteLine("PASS 16 real UDP endpoints, 240 confirmed directed pairs, only 15 Steam connections");
                CheckGameplayFrames(c,players);

                byte[] old=(byte[])c.wires[16].LastData.Clone();
                var denied=(byte[])old.Clone(); Put(denied,36+40,BitConverter.GetBytes(3UL));
                int sent=c.wires[Host].CountData;
                c.wires[Host].Queue.Add(new Frame{From=16,Data=denied});
                c.wires[Host].Queue.Add(new Frame{From=16,Data=old});
                c.wires[Host].Queue.Add(new Frame{From=17,Data=old});
                c.Pump();
                Check(c.wires[Host].CountData==sent,"spoofed source/replayed serial/outsider were forwarded");
                c.nodes[Host].OnSessionRequest(17); c.nodes[2].OnSessionRequest(3);
                Check(!c.wires[Host].Accepted.Contains(17) && !c.wires[2].Accepted.Contains(3),"untrusted P2P session accepted");

                c.Remove(16); players[16].Dispose();players.Remove(16);c.Pump();
                byte[] delayedLeave=c.wires[Host].LastLeave;
                foreach(var p in players.Values) p.Read();
                Check(c.Synced() && players.Values.All(p=>p.Seen.Count==14 && p.Removed.Contains(16)),"remove only the departed replica");
                c.Add(16);
                players[16]=new Player(16,99999);players[16].Attach(c.nodes[16]);
                // Original room members' direct paths stay up. New handshake may need the next ping.
                System.Threading.Thread.Sleep(1050);
                Tick(c,players,8);
                Check(c.Synced() && players.Where(p=>p.Key!=16).All(p=>p.Value.Seen[16][0]==99999),"rejoin must use fresh game session");
                c.wires[2].Queue.Add(new Frame{From=Host, Data=delayedLeave}); c.Pump();
                Check(c.nodes[2].GameConnected(16),"late departure removed a rejoined player");
                c.nodes[Host].SetHostReady(false); Tick(c,players,2);
                Check(!c.nodes[2].GameConnected(Host) && c.nodes[2].GameConnected(3),"guests should keep syncing when host game stops");
                c.nodes[Host].SetHostReady(true); Tick(c,players,4);
                Check(c.Synced(),"host game resumed");
                players[15].Restart(99015);
                Tick(c,players,5);
                Check(c.Synced() && players.Where(p=>p.Key!=15).All(p=>p.Value.Removed.Contains(15) &&
                    p.Value.Seen[15][0]==99015),"restart without leaving lobby must replace the old game actor");
                Console.WriteLine("PASS removal, uninterrupted 15-way roster, rejoin with new game session, spoof/replay isolation");

                c.wires[16].Path=2;c.Pump();
                Check(!c.nodes[16].IsDirect(Host) && !c.nodes[16].InGameSession,"relay route blocked");
                c.nodes[Host].Configure(Room,Host,Host,port,GameTransport.Protocol,Enumerable.Range(1,17).Select(n=>(ulong)n));
                Check(!c.nodes[Host].InGameSession && !c.nodes[Host].IsDirect(2),"17th participant rejected");
                Check(c.nodes[2].GameAddress!=null,"guest has local address");
                c.nodes[2].Configure(Room,2,Host,0,"gbt-coop-2",new[]{1UL,2UL});
                Check(c.nodes[2].GameAddress==null,"old protocol rejected");
                Console.WriteLine("PASS pure direct routing, room and protocol isolation, 17-player roster rejected");
            }
        }
        finally {foreach(var p in players.Values) p.Dispose();}
    }
    static void Main(string[] args)
    {
        if(args.Length>=2 && args[0]=="--bridge") {Bridge(int.Parse(args[1]),args.Length>2?int.Parse(args[2]):2);return;}
        Run();
    }
}
