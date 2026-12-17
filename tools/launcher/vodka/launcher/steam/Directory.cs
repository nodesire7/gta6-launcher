using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

namespace GbtSteam
{
    internal static class Native
    {
        const string Dll = "steam_api64.dll";
        [StructLayout(LayoutKind.Sequential)]
        internal struct Message { internal int User, Kind; internal IntPtr Data; internal int Size; }
        [StructLayout(LayoutKind.Sequential)]
        internal struct GameInfo { internal ulong Game; internal uint IP; internal ushort Port, QueryPort; internal ulong Lobby; }
        [DllImport("kernel32", CharSet = CharSet.Unicode, SetLastError = true)]
        internal static extern IntPtr LoadLibraryW(string path);
        [DllImport(Dll, CallingConvention = CallingConvention.Cdecl, EntryPoint = "SteamAPI_InitFlat")]
        internal static extern int InitFlat(IntPtr error);
        [DllImport(Dll, CallingConvention = CallingConvention.Cdecl, EntryPoint = "SteamAPI_Shutdown")]
        internal static extern void Shutdown();
        [DllImport(Dll, CallingConvention = CallingConvention.Cdecl, EntryPoint = "SteamAPI_SteamUser_v023")]
        internal static extern IntPtr SteamUser_v023();
        [DllImport(Dll, CallingConvention = CallingConvention.Cdecl, EntryPoint = "SteamAPI_SteamUtils_v011")]
        internal static extern IntPtr SteamUtils_v011();
        [DllImport(Dll, CallingConvention = CallingConvention.Cdecl, EntryPoint = "SteamAPI_SteamFriends_v018")]
        internal static extern IntPtr SteamFriends_v018();
        [DllImport(Dll, CallingConvention = CallingConvention.Cdecl, EntryPoint = "SteamAPI_SteamMatchmaking_v009")]
        internal static extern IntPtr SteamMatchmaking_v009();
        [DllImport(Dll, CallingConvention = CallingConvention.Cdecl, EntryPoint = "SteamAPI_ISteamUtils_GetAppID")]
        internal static extern uint GetAppID(IntPtr utils);
        [DllImport(Dll, CallingConvention = CallingConvention.Cdecl, EntryPoint = "SteamAPI_ISteamUser_BLoggedOn")]
        [return: MarshalAs(UnmanagedType.I1)]
        internal static extern bool BLoggedOn(IntPtr user);
        [DllImport(Dll, CallingConvention = CallingConvention.Cdecl, EntryPoint = "SteamAPI_ISteamUser_GetSteamID")]
        internal static extern ulong GetSteamID(IntPtr user);
        [DllImport(Dll, CallingConvention = CallingConvention.Cdecl, EntryPoint = "SteamAPI_ManualDispatch_Init")]
        internal static extern void ManualDispatch_Init();
        [DllImport(Dll, CallingConvention = CallingConvention.Cdecl, EntryPoint = "SteamAPI_GetHSteamPipe")]
        internal static extern int GetHSteamPipe();
        [DllImport(Dll, CallingConvention = CallingConvention.Cdecl, EntryPoint = "SteamAPI_ManualDispatch_RunFrame")]
        internal static extern void ManualDispatch_RunFrame(int pipe);
        [DllImport(Dll, CallingConvention = CallingConvention.Cdecl, EntryPoint = "SteamAPI_ManualDispatch_GetNextCallback")]
        [return: MarshalAs(UnmanagedType.I1)]
        internal static extern bool ManualDispatch_GetNextCallback(int pipe, out Message msg);
        [DllImport(Dll, CallingConvention = CallingConvention.Cdecl, EntryPoint = "SteamAPI_ManualDispatch_FreeLastCallback")]
        internal static extern void ManualDispatch_FreeLastCallback(int pipe);
        [DllImport(Dll, CallingConvention = CallingConvention.Cdecl, EntryPoint = "SteamAPI_ManualDispatch_GetAPICallResult")]
        [return: MarshalAs(UnmanagedType.I1)]
        internal static extern bool ManualDispatch_GetAPICallResult(int pipe, ulong call, [Out] byte[] data, int size, int kind, [MarshalAs(UnmanagedType.I1)] out bool failed);
        [DllImport(Dll, CallingConvention = CallingConvention.Cdecl, EntryPoint = "SteamAPI_ISteamMatchmaking_RequestLobbyList")]
        internal static extern ulong RequestLobbyList(IntPtr mm);
        [DllImport(Dll, CallingConvention = CallingConvention.Cdecl, EntryPoint = "SteamAPI_ISteamMatchmaking_AddRequestLobbyListStringFilter")]
        internal static extern void AddRequestLobbyListStringFilter(IntPtr mm, string key, string value, int comparison);
        [DllImport(Dll, CallingConvention = CallingConvention.Cdecl, EntryPoint = "SteamAPI_ISteamMatchmaking_AddRequestLobbyListDistanceFilter")]
        internal static extern void AddRequestLobbyListDistanceFilter(IntPtr mm, int distance);
        [DllImport(Dll, CallingConvention = CallingConvention.Cdecl, EntryPoint = "SteamAPI_ISteamMatchmaking_AddRequestLobbyListResultCountFilter")]
        internal static extern void AddRequestLobbyListResultCountFilter(IntPtr mm, int limit);
        [DllImport(Dll, CallingConvention = CallingConvention.Cdecl, EntryPoint = "SteamAPI_ISteamMatchmaking_GetLobbyByIndex")]
        internal static extern ulong GetLobbyByIndex(IntPtr mm, int index);
        [DllImport(Dll, CallingConvention = CallingConvention.Cdecl, EntryPoint = "SteamAPI_ISteamMatchmaking_CreateLobby")]
        internal static extern ulong CreateLobby(IntPtr mm, int visibility, int capacity);
        [DllImport(Dll, CallingConvention = CallingConvention.Cdecl, EntryPoint = "SteamAPI_ISteamMatchmaking_JoinLobby")]
        internal static extern ulong JoinLobby(IntPtr mm, ulong lobby);
        [DllImport(Dll, CallingConvention = CallingConvention.Cdecl, EntryPoint = "SteamAPI_ISteamMatchmaking_LeaveLobby")]
        internal static extern void LeaveLobby(IntPtr mm, ulong lobby);
        [DllImport(Dll, CallingConvention = CallingConvention.Cdecl, EntryPoint = "SteamAPI_ISteamMatchmaking_SetLobbyType")]
        [return: MarshalAs(UnmanagedType.I1)]
        internal static extern bool SetLobbyType(IntPtr mm, ulong lobby, int kind);
        [DllImport(Dll, CallingConvention = CallingConvention.Cdecl, EntryPoint = "SteamAPI_ISteamMatchmaking_SetLobbyData")]
        [return: MarshalAs(UnmanagedType.I1)]
        internal static extern bool SetLobbyData(IntPtr mm, ulong lobby, string key, byte[] value);
        [DllImport(Dll, CallingConvention = CallingConvention.Cdecl, EntryPoint = "SteamAPI_ISteamMatchmaking_GetLobbyData")]
        internal static extern IntPtr GetLobbyData(IntPtr mm, ulong lobby, string key);
        [DllImport(Dll, CallingConvention = CallingConvention.Cdecl, EntryPoint = "SteamAPI_ISteamMatchmaking_GetNumLobbyMembers")]
        internal static extern int GetNumLobbyMembers(IntPtr mm, ulong lobby);
        [DllImport(Dll, CallingConvention = CallingConvention.Cdecl, EntryPoint = "SteamAPI_ISteamMatchmaking_GetLobbyMemberByIndex")]
        internal static extern ulong GetLobbyMemberByIndex(IntPtr mm, ulong lobby, int index);
        [DllImport(Dll, CallingConvention = CallingConvention.Cdecl, EntryPoint = "SteamAPI_ISteamMatchmaking_GetLobbyMemberLimit")]
        internal static extern int GetLobbyMemberLimit(IntPtr mm, ulong lobby);
        [DllImport(Dll, CallingConvention = CallingConvention.Cdecl, EntryPoint = "SteamAPI_ISteamMatchmaking_GetLobbyOwner")]
        internal static extern ulong GetLobbyOwner(IntPtr mm, ulong lobby);
        [DllImport(Dll, CallingConvention = CallingConvention.Cdecl, EntryPoint = "SteamAPI_ISteamMatchmaking_SetLobbyJoinable")]
        [return: MarshalAs(UnmanagedType.I1)]
        internal static extern bool SetLobbyJoinable(IntPtr mm, ulong lobby, [MarshalAs(UnmanagedType.I1)] bool joinable);
        [DllImport(Dll, CallingConvention = CallingConvention.Cdecl, EntryPoint = "SteamAPI_ISteamMatchmaking_RequestLobbyData")]
        [return: MarshalAs(UnmanagedType.I1)]
        internal static extern bool RequestLobbyData(IntPtr mm, ulong lobby);
        [DllImport(Dll, CallingConvention = CallingConvention.Cdecl, EntryPoint = "SteamAPI_ISteamFriends_GetFriendCount")]
        internal static extern int GetFriendCount(IntPtr friends, int flags);
        [DllImport(Dll, CallingConvention = CallingConvention.Cdecl, EntryPoint = "SteamAPI_ISteamFriends_GetFriendByIndex")]
        internal static extern ulong GetFriendByIndex(IntPtr friends, int index, int flags);
        [DllImport(Dll, CallingConvention = CallingConvention.Cdecl, EntryPoint = "SteamAPI_ISteamFriends_GetFriendPersonaName")]
        internal static extern IntPtr GetFriendPersonaName(IntPtr friends, ulong id);
        [DllImport(Dll, CallingConvention = CallingConvention.Cdecl, EntryPoint = "SteamAPI_ISteamFriends_GetPersonaName")]
        internal static extern IntPtr GetPersonaName(IntPtr friends);
        [DllImport(Dll, CallingConvention = CallingConvention.Cdecl, EntryPoint = "SteamAPI_ISteamFriends_GetFriendPersonaState")]
        internal static extern int GetFriendPersonaState(IntPtr friends, ulong id);
        [DllImport(Dll, CallingConvention = CallingConvention.Cdecl, EntryPoint = "SteamAPI_ISteamFriends_GetFriendGamePlayed")]
        [return: MarshalAs(UnmanagedType.I1)]
        internal static extern bool GetFriendGamePlayed(IntPtr friends, ulong id, out GameInfo info);
        [DllImport(Dll, CallingConvention = CallingConvention.Cdecl, EntryPoint = "SteamAPI_ISteamFriends_SetRichPresence")]
        [return: MarshalAs(UnmanagedType.I1)]
        internal static extern bool SetRichPresence(IntPtr friends, string key, string value);
        [DllImport(Dll, CallingConvention = CallingConvention.Cdecl, EntryPoint = "SteamAPI_ISteamFriends_GetFriendRichPresence")]
        internal static extern IntPtr GetFriendRichPresence(IntPtr friends, ulong id, string key);
        [DllImport(Dll, CallingConvention = CallingConvention.Cdecl, EntryPoint = "SteamAPI_ISteamFriends_RequestFriendRichPresence")]
        internal static extern void RequestFriendRichPresence(IntPtr friends, ulong id);
    }

    internal sealed class RoomInfo
    {
        public string id, name, host, hostId, version;
        public int count, capacity;
        public bool @public;
    }

    internal sealed class SteamDirectory : IDisposable
    {
        const string SchemaKey = "gbt_coop_schema", Schema = "gbt-coop-room-2";
        const string Presence = "gbt_coop_room_v2";
        const int FriendImmediate = 4;
        const string DllHash = "E6D9BAFB9A41E42FBA7B21553DB49F8719027AF3F0DEB23FF86CFC44D60E776D";
        readonly Stopwatch clock = Stopwatch.StartNew();
        readonly HashSet<ulong> listed = new HashSet<ulong>();
        readonly Dictionary<ulong,long> friendRequests = new Dictionary<ulong,long>();
        readonly Dictionary<ulong,long> dataRequests = new Dictionary<ulong,long>();
        readonly IntPtr user, mm, friends;
        readonly ulong self;
        readonly int pipe;
        readonly GameTransport transport;
        ulong current, owner, listCall, waiting;
        int gamePort, countPublished, waitKind;
        byte[] result;
        bool completed, disposed, publishedPresence, running, testMode;
        string lastError = "", roomVersion;
        long lastSearch = -60000, nextMembers;
        ulong[] members = new ulong[0];
        static readonly string[] Status = { "离线", "在线", "忙碌", "离开", "打盹", "寻找交易", "寻找游戏", "隐身" };

        public SteamDirectory(bool testing)
        {
            testMode = testing;
            string path = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "steam_api64.dll");
            using (var file = File.OpenRead(path))
            using (var hash = SHA256.Create())
                if (BitConverter.ToString(hash.ComputeHash(file)).Replace("-", "") != DllHash)
                    throw new IOException("Steam 运行库校验失败，请重新安装启动器。");
            if (Native.LoadLibraryW(path) == IntPtr.Zero) throw new IOException("无法加载 Steam 运行库。");
            Environment.SetEnvironmentVariable("SteamAppId", "480");
            Environment.SetEnvironmentVariable("SteamGameId", "480");
            var error = Marshal.AllocHGlobal(1024);
            try { if (Native.InitFlat(error) != 0) throw new IOException("Steam 未就绪，请打开 Steam 客户端并登录后重试。"); }
            finally { Marshal.FreeHGlobal(error); }
            try
            {
                user = Native.SteamUser_v023(); mm = Native.SteamMatchmaking_v009();
                friends = Native.SteamFriends_v018();
                var utils = Native.SteamUtils_v011();
                if (user == IntPtr.Zero || mm == IntPtr.Zero || friends == IntPtr.Zero || utils == IntPtr.Zero ||
                    Native.GetAppID(utils) != 480 || !Native.BLoggedOn(user))
                    throw new IOException("Steam 联机接口不可用，请确认客户端已登录。");
                self = Native.GetSteamID(user);
                Native.ManualDispatch_Init();
                pipe = Native.GetHSteamPipe();
                transport = new GameTransport();
                running = true;
            }
            catch { Native.Shutdown(); throw; }
        }

        static string Text(IntPtr pointer)
        {
            if (pointer == IntPtr.Zero) return "";
            int size = 0;
            while (size < 4096 && Marshal.ReadByte(pointer, size) != 0) ++size;
            var bytes = new byte[size];
            Marshal.Copy(pointer, bytes, 0, size);
            return Encoding.UTF8.GetString(bytes);
        }
        static string Clean(string value, int max)
        {
            return new string((value ?? "").Where(c => !Char.IsControl(c)).Take(max).ToArray()).Trim();
        }
        static bool IsRoom(ulong id)
        {
            return id >> 56 == 1 && ((id >> 52) & 15) == 8 && ((id >> 32) & 0x40000) != 0;
        }
        static bool Personal(ulong id) { return (id >> 32) == 0x01100001 && (uint)id != 0; }
        string Meta(ulong room, string key) { return Text(Native.GetLobbyData(mm, room, key)); }
        void Set(string key, string value)
        {
            if (!Native.SetLobbyData(mm, current, key, Encoding.UTF8.GetBytes(value + "\0")))
                throw new IOException("Steam 未能保存房间信息。");
        }

        // The same native pipe carries list, create/join and peer events.
        // Only consume result payloads issued by this process; an expired join is undone.
        public void Pump()
        {
            if (!running) return;
            Native.ManualDispatch_RunFrame(pipe);
            Native.Message msg;
            while (Native.ManualDispatch_GetNextCallback(pipe, out msg))
            {
                try
                {
                    if (msg.Kind == 703 && msg.Size == 16)
                    {
                        ulong call = (ulong)Marshal.ReadInt64(msg.Data);
                        int kind = Marshal.ReadInt32(msg.Data, 8), size = Marshal.ReadInt32(msg.Data, 12);
                        if ((kind != 510 && kind != 513 && kind != 504) || size < 4 || size > 64) continue;
                        bool failed;
                        var bytes = new byte[size];
                        if (!Native.ManualDispatch_GetAPICallResult(pipe, call, bytes, size, kind, out failed) || failed)
                            bytes = null;
                        if (call == listCall && kind == 510)
                        {
                            listCall = 0;
                            if (bytes == null) { lastError = "Steam 房间列表刷新失败。"; continue; }
                            int count = Math.Min(50, BitConverter.ToInt32(bytes, 0));
                            listed.Clear();
                            for (int i = 0; i < count; ++i)
                            {
                                ulong id = Native.GetLobbyByIndex(mm, i);
                                if (IsRoom(id)) listed.Add(id);
                            }
                            lastError = "";
                        }
                        else if (call == waiting && kind == waitKind) { completed = true; result = bytes; }
                        else if (bytes != null && (kind == 513 || kind == 504))
                        {
                            ulong id = kind == 513 && size >= 16 && BitConverter.ToInt32(bytes, 0) == 1 ? BitConverter.ToUInt64(bytes, 8)
                                : kind == 504 && size >= 20 && BitConverter.ToUInt32(bytes, 16) == 1 ? BitConverter.ToUInt64(bytes, 0) : 0;
                            if (IsRoom(id) && id != current) Native.LeaveLobby(mm, id);
                        }
                    }
                    if (msg.Kind == 1202 && msg.Size >= 8 && current != 0)
                    {
                        SyncMembers();
                        transport.OnSessionRequest((ulong)Marshal.ReadInt64(msg.Data));
                    }
                    if ((msg.Kind == 506 || msg.Kind == 512) && msg.Size >= 8 && current != 0 && (ulong)Marshal.ReadInt64(msg.Data) == current)
                    {
                        if (msg.Kind == 512) { Leave(); lastError = "Steam 已关闭当前房间。"; }
                        else nextMembers = 0;
                    }
                }
                finally { Native.ManualDispatch_FreeLastCallback(pipe); }
            }
            if (listCall != 0 && clock.ElapsedMilliseconds - lastSearch > 15000)
            { listCall = 0; lastError = "Steam 刷新超时，请重试。"; }
            if (current != 0)
            {
                if (clock.ElapsedMilliseconds >= nextMembers) SyncMembers();
                if (current != 0) transport.Pump();
            }
        }

        byte[] Wait(ulong call, int kind)
        {
            if (call == 0) throw new IOException("Steam 未接受房间操作。");
            waiting = call; waitKind = kind; completed = false; result = null;
            try
            {
                long deadline = clock.ElapsedMilliseconds + 14500;
                do
                {
                    Pump();
                    if (completed)
                    {
                        if (result == null) throw new IOException("Steam 房间操作失败，请刷新后重试。");
                        return result;
                    }
                    Thread.Sleep(10);
                } while (clock.ElapsedMilliseconds < deadline);
                throw new IOException("Steam 房间操作超时，请刷新后重试。");
            }
            finally { waiting = 0; result = null; }
        }

        void Search(bool force)
        {
            if (listCall != 0 || clock.ElapsedMilliseconds - lastSearch < (force ? 2000 : 30000)) return;
            lastSearch = clock.ElapsedMilliseconds;
            Native.AddRequestLobbyListStringFilter(mm, SchemaKey, Schema, 0);
            Native.AddRequestLobbyListDistanceFilter(mm, 3);
            Native.AddRequestLobbyListResultCountFilter(mm, 50);
            listCall = Native.RequestLobbyList(mm);
            if (listCall == 0) lastError = "Steam 未能开始刷新。";
        }

        RoomInfo Describe(ulong id)
        {
            if (!IsRoom(id) || Meta(id, SchemaKey) != Schema) return null;
            ulong host;
            string version = Meta(id, "gbt_version"), name = Clean(Meta(id, "gbt_name"), 48);
            if (!UInt64.TryParse(Meta(id, "gbt_owner"), out host) || !Personal(host) || version != GameTransport.Protocol || name == "") return null;
            int capacity = Native.GetLobbyMemberLimit(mm, id);
            if (capacity == 0) Int32.TryParse(Meta(id, "gbt_limit"), out capacity);
            int count = Native.GetNumLobbyMembers(mm, id);
            if (count == 0) Int32.TryParse(Meta(id, "gbt_count"), out count);
            if (capacity < 2 || capacity > GameTransport.MaxPlayers || count < 1 || count > capacity) return null;
            return new RoomInfo { id = id.ToString(), name = name, host = Clean(Meta(id, "gbt_host"), 48),
                hostId = host.ToString(), version = version, count = count, capacity = capacity, @public = Meta(id,"gbt_public") == "1" };
        }

        IEnumerable<ulong> GetFriends()
        {
            int count = Native.GetFriendCount(friends, FriendImmediate);
            for (int i = 0; i < count; i++)
            {
                ulong id = Native.GetFriendByIndex(friends, i, FriendImmediate);
                if (Personal(id)) yield return id;
            }
        }

        bool Due(Dictionary<ulong,long> cache, ulong id, int ttl)
        {
            long before, now = clock.ElapsedMilliseconds;
            if (cache.TryGetValue(id, out before) && now - before < ttl) return false;
            if (cache.Count > 4096) cache.Clear();
            cache[id] = now; return true;
        }
        RoomInfo FriendRoom(ulong friend, Dictionary<ulong,RoomInfo> publicRooms, bool request)
        {
            Native.GameInfo game;
            if (!Native.GetFriendGamePlayed(friends, friend, out game) || game.Game != 480) return null;
            if (request && Due(friendRequests, friend, 30000)) Native.RequestFriendRichPresence(friends, friend);
            string value = Text(Native.GetFriendRichPresence(friends, friend, Presence));
            ulong advertised;
            UInt64.TryParse(value, out advertised);
            // A friend can have another App 480 program active. Verify the schema for
            // each candidate, with Steam's live lobby first and our presence key second.
            foreach (ulong id in new[] { game.Lobby, advertised }.Where(IsRoom).Distinct())
            {
                RoomInfo known;
                if (publicRooms.TryGetValue(id, out known)) return known;
                if (request && id != current && Due(dataRequests, id, 10000)) Native.RequestLobbyData(mm, id);
                known = Describe(id);
                if (known != null) return known;
            }
            return null;
        }
        Dictionary<ulong,RoomInfo> PublicRooms()
        {
            var result = new Dictionary<ulong,RoomInfo>();
            foreach (var id in listed.Concat(new[]{current}).Distinct())
            {
                RoomInfo info = Describe(id);
                if (info != null && info.@public) result[id] = info;
            }
            return result;
        }

        void SyncMembers()
        {
            nextMembers = clock.ElapsedMilliseconds + 500;
            if (current == 0) return;
            int count = Native.GetNumLobbyMembers(mm, current);
            if (!Native.BLoggedOn(user) || Native.GetLobbyOwner(mm, current) != owner || count < 1 || count > GameTransport.MaxPlayers)
            {
                Leave(); lastError = "Steam 房主已离开或连接中断，房间已关闭。"; return;
            }
            members = Enumerable.Range(0,count).Select(i => Native.GetLobbyMemberByIndex(mm,current,i)).Where(Personal).ToArray();
            if (!members.Contains(self) || !members.Contains(owner))
            {
                Leave(); lastError = "已退出 Steam 房间。"; return;
            }
            if (owner == self && count != countPublished)
            {
                Set("gbt_count", count.ToString()); countPublished = count;
            }
            transport.Configure(current, self, owner, gamePort, roomVersion, members);
        }

        object Current()
        {
            var info = Describe(current);
            if (info == null) return null;
            return new { info.id, info.name, info.host, info.hostId, info.capacity, count = members.Length,
                info.version, info.@public, isHost = owner == self, gamePort, gameAddress = transport.GameAddress,
                gameReady = Meta(current,"gbt_ready") == "1", gameConnected = transport.InGameSession,
                latencyMs = owner == self ? null : transport.Latency(owner),
                transportStatus = transport.Status,
                members = members.Select(id => new { id = id.ToString(), name = Clean(Text(id == self ? Native.GetPersonaName(friends) : Native.GetFriendPersonaName(friends,id)),48),
                    isHost = id == owner, isSelf = id == self, latencyMs = id == self ? (int?)null : transport.Latency(id), isDirect = id != self && transport.IsDirect(id),
                    gameConnected = id == self ? transport.InGameSession : transport.GameConnected(id) }).ToArray() };
        }

        object State()
        {
            bool online = Native.BLoggedOn(user);
            if (!online && current != 0) Leave();
            var rooms = online ? PublicRooms() : new Dictionary<ulong,RoomInfo>();
            var rows = new List<object>();
            if (online)
                foreach (var id in GetFriends())
                {
                    int index = Native.GetFriendPersonaState(friends, id);
                    bool present = index > 0 && index < 7;
                    var info = present ? FriendRoom(id,rooms,true) : null;
                    rows.Add(new { id = id.ToString(), name = Clean(Text(Native.GetFriendPersonaName(friends,id)),48),
                        status = index >= 0 && index < Status.Length ? Status[index] : "状态未知", online = present,
                        roomId = info == null ? null : info.id, joinable = current == 0 && info != null && info.count < info.capacity });
                }
            return new { available = online, refreshing = listCall != 0, lastError = online ? lastError : "Steam 已离线，请重新连接客户端。",
                rooms = rooms.Values.OrderBy(r=>r.name).ThenBy(r=>r.id).ToArray(), friends = rows, room = Current() };
        }

        static string Arg(Dictionary<string,object> args, string key)
        {
            object value; return args.TryGetValue(key,out value) ? Convert.ToString(value, CultureInfo.InvariantCulture) : "";
        }
        static int Number(Dictionary<string,object> args, string key, int min, int max)
        {
            int number;
            if (!Int32.TryParse(Arg(args,key), out number) || number < min || number > max) throw new ArgumentException("无效参数：" + key);
            return number;
        }
        static bool Flag(Dictionary<string,object> args, string key)
        {
            object value;
            if (!args.TryGetValue(key, out value) || !(value is bool)) throw new ArgumentException("无效参数：" + key);
            return (bool)value;
        }
        void Announce()
        {
            if (!testMode) publishedPresence = Native.SetRichPresence(friends, Presence, current.ToString());
        }
        void Host(Dictionary<string,object> args)
        {
            if (current != 0) throw new IOException("请先离开当前 Steam 房间。");
            string name = Clean(Arg(args,"name"),48), version = Arg(args,"version");
            if (name == "" || version != GameTransport.Protocol) throw new ArgumentException("房间名称或 GBT 联机协议版本无效。");
            int capacity = Number(args,"capacity",2,GameTransport.MaxPlayers), port = Number(args,"gamePort",1,65535);
            bool visible = Flag(args,"public");
            byte[] bytes = Wait(Native.CreateLobby(mm, 0, capacity),513);
            if (bytes.Length < 16 || BitConverter.ToInt32(bytes,0) != 1) throw new IOException("Steam 拒绝创建房间。");
            ulong id = BitConverter.ToUInt64(bytes,8);
            if (!IsRoom(id)) throw new IOException("Steam 返回了无效房间。");
            current = id; owner = self; roomVersion = version; gamePort = port;
            try
            {
                if (Native.GetLobbyOwner(mm,id) != self) throw new IOException("无法确认 Steam 房主身份。");
                Set("gbt_name",name); Set("gbt_host",Clean(Text(Native.GetPersonaName(friends)),48));
                Set("gbt_owner",owner.ToString()); Set("gbt_version",version); Set("gbt_limit",capacity.ToString());
                Set("gbt_count","1"); countPublished = 1; Set("gbt_ready","0"); Set("gbt_public", visible && !testMode ? "1" : "0");
                Set(SchemaKey,Schema);
                if (!testMode && !Native.SetLobbyType(mm,id,visible ? 2 : 1)) throw new IOException("Steam 无法设置房间可见性。");
                SyncMembers();
                if (current == 0) throw new IOException("Steam 房间创建后已关闭。");
                Announce(); lastError = "";
            }
            catch { Leave(); throw; }
        }
        void Join(Dictionary<string,object> args)
        {
            if (current != 0) throw new IOException("请先离开当前 Steam 房间。");
            ulong id;
            if (!UInt64.TryParse(Arg(args,"id"),out id) || !IsRoom(id)) throw new ArgumentException("Steam 房间标识无效。");
            string version = Arg(args,"version");
            if (version != GameTransport.Protocol) throw new ArgumentException("GBT 联机协议版本无效。");
            var rooms = PublicRooms();
            RoomInfo info;
            if (!rooms.TryGetValue(id,out info))
                info = GetFriends().Select(f=>FriendRoom(f,rooms,false)).FirstOrDefault(r=>r!=null && r.id == id.ToString());
            if (info == null) throw new IOException("房间已关闭或不在 Steam 目录中，请刷新列表。");
            if (info.version != version) throw new IOException("双方 GBT 联机协议版本不一致，无法加入。");
            if (info.count >= info.capacity) throw new IOException("Steam 房间已满。");
            byte[] bytes = Wait(Native.JoinLobby(mm,id),504);
            if (bytes.Length < 20 || BitConverter.ToUInt64(bytes,0) != id || BitConverter.ToUInt32(bytes,16) != 1)
                throw new IOException("Steam 拒绝加入房间，房间可能已满或好友权限已变更。");
            try
            {
                ulong actualOwner = Native.GetLobbyOwner(mm,id);
                var entered = Describe(id);
                if (entered == null || entered.version != version || actualOwner.ToString() != info.hostId || entered.hostId != info.hostId)
                    throw new IOException("房主或 GBT 联机协议已变化，请重新选择房间。");
                current = id; owner = actualOwner; roomVersion = version; gamePort = 0;
                SyncMembers();
                if (current == 0) throw new IOException("Steam 房间已关闭。");
                Announce(); lastError = "";
            }
            catch
            {
                if (current == id) Leave();
                else Native.LeaveLobby(mm,id);
                throw;
            }
        }

        void Leave()
        {
            ulong old = current;
            if (old == 0) return;
            current = 0; members = new ulong[0];
            try
            {
                transport.Reset();
                if (publishedPresence)
                {
                    Native.SetRichPresence(friends,Presence,""); publishedPresence = false;
                }
                if (owner == self && Native.GetLobbyOwner(mm,old) == self)
                {
                    Native.SetLobbyJoinable(mm,old,false);
                    Native.SetLobbyData(mm,old,SchemaKey,new byte[]{0});
                }
            }
            finally
            {
                Native.LeaveLobby(mm,old); listed.Remove(old);
                owner = 0; roomVersion = ""; countPublished = 0;
            }
        }

        public object Run(Dictionary<string,object> request)
        {
            string action = Arg(request,"action");
            if (action == "session")
            {
                if (current != 0 && !Native.BLoggedOn(user)) Leave();
                return new { room = Current() };
            }
            if (action == "leave") Leave();
            else if ((action == "state" || action == "refresh") && Native.BLoggedOn(user)) Search(action == "refresh");
            else if (action == "host" || action == "join" || action == "ready")
            {
                if (!Native.BLoggedOn(user)) throw new IOException("Steam 已离线。");
                if (action == "host") Host(request);
                else if (action == "join") Join(request);
                else
                {
                    if (current == 0 || Arg(request,"id") != current.ToString() || owner != self || Native.GetLobbyOwner(mm,current) != self)
                        throw new IOException("仅当前房主可以更改这个房间的游戏状态。");
                    bool ready = Flag(request, "ready");
                    if (!ready) transport.SetHostReady(false);
                    Set("gbt_ready", ready ? "1" : "0");
                    if (ready) transport.SetHostReady(true);
                }
            }
            else if (action != "state" && action != "refresh") throw new ArgumentException("未知 Steam 操作。");
            return State();
        }

        internal object SelfTest()
        {
            if (!testMode) throw new InvalidOperationException();
            Search(true);
            var deadline = clock.ElapsedMilliseconds + 16000;
            while (listCall != 0 && clock.ElapsedMilliseconds < deadline) { Pump(); Thread.Sleep(10); }
            if (listCall != 0 || lastError.Length != 0) throw new IOException("未通过 Steam 公开目录查询");
            Host(new Dictionary<string,object> { { "name","Steam 本机目录测试" },{ "version",GameTransport.Protocol },{ "gamePort",49199 },{ "capacity",2 },{ "public",false } });
            var info=Describe(current);
            bool privateVerified=info != null && !info.@public && info.count == 1 && info.name == "Steam 本机目录测试" && members.Length == 1 && members[0] == self;
            int returnedFriends = GetFriends().Count();
            State();
            if (!privateVerified || returnedFriends != Native.GetFriendCount(friends,FriendImmediate)) throw new IOException("未通过 Steam 私密房间/好友查询");
            Leave();
            return new { filteredQuery = true, friendsRead = true, privateRoomCreated = true, oneMember = true, left = current == 0 };
        }

        public void Dispose()
        {
            if (disposed) return;
            disposed = true;
            try { Leave(); transport.Dispose(); }
            finally { running = false; Native.Shutdown(); }
        }
    }

    internal static class Program
    {
        static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = 1024*1024 };
        static int Main(string[] args)
        {
            Console.InputEncoding = new UTF8Encoding(false);
            Console.OutputEncoding = new UTF8Encoding(false);
            bool testing = args.Length == 1 && args[0] == "--self-test";
            SteamDirectory directory = null;
            try
            {
                if (testing)
                {
                    directory = new SteamDirectory(true);
                    Console.WriteLine("GBT " + Json.Serialize(new {ok=true,state=directory.SelfTest()})); return 0;
                }
                using (var requests = new BlockingCollection<string>(8))
                {
                    var reader = new Thread(() =>
                    {
                        try
                        {
                            string line;
                            while ((line = Console.ReadLine()) != null) requests.Add(line);
                        }
                        catch (IOException) { }
                        catch (ObjectDisposedException) { return; }
                        try { requests.CompleteAdding(); } catch (ObjectDisposedException) { }
                    });
                    reader.IsBackground = true; reader.Start();
                    while (!requests.IsCompleted)
                    {
                        try { if (directory != null) directory.Pump(); }
                        catch (Exception) { directory.Dispose(); directory = null; }
                        string line;
                        if (!requests.TryTake(out line,10)) continue;
                        try
                        {
                            if (line.Length > 8192) throw new ArgumentException("请求过长。");
                            var request = Json.Deserialize<Dictionary<string,object>>(line);
                            if (request == null || !request.ContainsKey("action")) throw new ArgumentException("缺少 Steam 操作。");
                            if (Object.Equals(request["action"],"stop"))
                            {
                                Console.WriteLine("GBT " + Json.Serialize(new {ok=true})); return 0;
                            }
                            if (directory == null) directory = new SteamDirectory(false);
                            Console.WriteLine("GBT " + Json.Serialize(new {ok=true,state=directory.Run(request)}));
                        }
                        catch (Exception ex)
                        {
                            string error = ex is IOException || ex is ArgumentException ? ex.Message : "Steam 接口暂不可用，请重试。";
                            Console.WriteLine("GBT " + Json.Serialize(new {ok=false,error=error}));
                        }
                    }
                }
                return 0;
            }
            catch (Exception ex)
            {
                Console.WriteLine("GBT " + Json.Serialize(new {ok=false,error=ex.Message})); return 1;
            }
            finally { if (directory != null) directory.Dispose(); }
        }
    }
}
