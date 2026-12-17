#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <winsock2.h>
#include <bcrypt.h>
#include <algorithm>
#include <array>
#include <cwchar>
#include "session.h"
#include "natives.h"
#include "vehicles.h"
#include "combat_game.h"

namespace {
using namespace gbt;
Config settings;
bool registered=false, networkStarted=false;
HANDLE activeInstance=nullptr;
SOCKET channel=INVALID_SOCKET;
sockaddr_in destination{};
uint32_t localSession=0, outgoing=0;
uint64_t nextSend=0, lastGateway=0;
size_t renderStart=0;
uint64_t ownAuthor=0;
VehicleWorld vehicles;
CombatCapture localCombat;
Encounter encounter;
HostDamageEvents npcHits;

struct Peer {
    Snapshot current{}, previous{};
    uint64_t lastPacket=0, nextSpawn=0, actorModel=0;
    Ped actor{};
    uint32_t applied=0;
    bool seated=false;
    CombatReplica combat{};
};
std::array<Peer,peerLimit> peers{};
bool openNetwork() {
    WSADATA data{};
    if (WSAStartup(MAKEWORD(2,2), &data)!=0) return false;
    networkStarted=true;
    if (BCryptGenRandom(nullptr,reinterpret_cast<PUCHAR>(&localSession),sizeof(localSession),
                        BCRYPT_USE_SYSTEM_PREFERRED_RNG)<0 || !localSession) return false;
    channel=socket(AF_INET,SOCK_DGRAM,IPPROTO_UDP);
    if (channel==INVALID_SOCKET) return false;
    BOOL exclusive=TRUE;
    if (setsockopt(channel,SOL_SOCKET,SO_EXCLUSIVEADDRUSE,reinterpret_cast<char*>(&exclusive),sizeof(exclusive))!=0)
        return false;
    sockaddr_in local{};
    local.sin_family=AF_INET;
    local.sin_addr.s_addr=htonl(INADDR_LOOPBACK);
    local.sin_port=htons(settings.role==Role::host ? settings.port : 0);
    unsigned long nonblocking=1;
    if (bind(channel,reinterpret_cast<sockaddr*>(&local),sizeof(local))!=0 ||
        ioctlsocket(channel,FIONBIO,&nonblocking)!=0) return false;
    if (settings.role==Role::guest) { destination=local; destination.sin_port=htons(settings.port); }
    return true;
}
void closeNetwork() {
    if (channel!=INVALID_SOCKET) { closesocket(channel); channel=INVALID_SOCKET; }
    if (networkStarted) { WSACleanup(); networkStarted=false; }
}
void removeActor(Peer& peer, Ped local) {
    vehicles.detachRemote(peer.actor,local);
    if (peer.actor.valid() && peer.actor!=local && ENTITY::DOES_ENTITY_EXIST(peer.actor) && !PED::IS_PED_A_PLAYER(peer.actor)) {
        PED::DELETE_PED(reinterpret_cast<uintptr_t>(&peer.actor));
    }
    peer.actor={}; peer.actorModel=0; peer.applied=0; peer.seated=false; peer.combat={};
}
void forget(Peer& peer, Ped local) {
    if (settings.role==Role::guest && peer.current.role==Role::host) {
        clearEnemy(encounter,local);
        clearReceivedHits(npcHits);
    }
    removeActor(peer,local);
    peer={};
}
void receive(uint64_t now, Ped local) {
    // UDP is local IPC. Steam membership and source identities are verified in the bridge.
    // A guest has a configured gateway; a host learns its single gateway from a valid snapshot.
    for (int n=0;n<64;++n) {
        sockaddr_in addr{};
        int len=sizeof(addr);
        Snapshot s{};
        int bytes=recvfrom(channel,reinterpret_cast<char*>(&s),sizeof(s),0,reinterpret_cast<sockaddr*>(&addr),&len);
        if (bytes==SOCKET_ERROR) {
            if (WSAGetLastError()==WSAEMSGSIZE) continue;
            break;
        }
        if (bytes!=sizeof(s) || addr.sin_family!=AF_INET || addr.sin_addr.s_addr!=htonl(INADDR_LOOPBACK) ||
            !addr.sin_port || (destination.sin_port && destination.sin_port!=addr.sin_port) || !envelope(s)) continue;
        if (ownAuthor && s.recipient!=ownAuthor) continue;
        auto peer=std::find_if(peers.begin(),peers.end(),[&](const Peer& p) { return p.current.author==s.author; });
        if (s.type==2) {
            if (destination.sin_port && peer!=peers.end() && departure(s)) forget(*peer,local);
            continue;
        }
        if (!valid(s,settings.role)) continue;
        if (peer==peers.end()) {
            peer=std::find_if(peers.begin(),peers.end(),[](const Peer& p) { return !p.current.author; });
            if (peer==peers.end()) continue;
        } else if (s.session!=peer->current.session || s.role!=peer->current.role ||
                   !newer(s.sequence,peer->current.sequence)) continue;
        peer->previous=peer->current;
        peer->current=s; peer->lastPacket=now;
        ownAuthor=s.recipient; destination=addr; lastGateway=now;
    }
}
uint64_t modelKey(Entity entity) {
    // The SDK documents 64-bit model keys; its generated GET_ENTITY_MODEL wrapper
    // narrows the native result to Hash (32 bits). Use the same public SDK native with its full result.
    return vh::invoke<uint64_t>(0x6DEF2C9A2589560Cull,entity);
}
bool readPlayer(Ped local, Snapshot& s) {
    if (!local.valid() || !ENTITY::DOES_ENTITY_EXIST(local)) return false;
    const auto pos=ENTITY::GET_ENTITY_COORDS(local,FALSE);
    Snapshot sample=s;
    sample.model=modelKey(local);
    sample.x=pos.x; sample.y=pos.y; sample.z=pos.z;
    sample.heading=ENTITY::GET_ENTITY_HEADING(local);
    if (!sample.model || !finitePosition(sample)) return false;
    sample.ready=1; s=sample;
    return true;
}
void render(Peer& p, Ped local, uint64_t now, bool& maySpawn) {
    const auto& remote=p.current;
    const auto& previous=p.previous;
    auto& actor=p.actor;
    if (!remote.ready) { removeActor(p,local); return; }
    if (actor.valid() && (actor==local || !ENTITY::DOES_ENTITY_EXIST(actor) || p.actorModel!=remote.model ||
                          PED::IS_PED_A_PLAYER(actor))) removeActor(p,local);
    if (!actor.valid()) {
        if (!maySpawn || now<p.nextSpawn) return;
        p.nextSpawn=now+1000;
        // IS_MODEL_A_PED accepts the same 64-bit model key used by spawnPed.
        if (!vh::invoke<BOOL>(0x292E82253C0F6216ull,remote.model)) return;
        maySpawn=false; // spawnPed may yield multiple game frames. Service the network between spawns.
        Ped spawned{};
        if (!spawnPed(remote.model,{remote.x,remote.y,remote.z},remote.heading,&spawned) ||
            !spawned.valid() || spawned==local || PED::IS_PED_A_PLAYER(spawned)) return;
        actor=spawned; p.actorModel=remote.model;
        PED::SET_BLOCKING_OF_NON_TEMPORARY_EVENTS(actor,TRUE);
        ENTITY::SET_ENTITY_COLLISION(actor,TRUE,TRUE,FALSE);
        ENTITY::FREEZE_ENTITY_POSITION(actor,TRUE);
    }
    if (remote.vehicle.mode) {
        bool applied = false;
        p.seated=vehicles.seatRemote(actor,local,remote.author,remote.session,remote.vehicle,applied);
        if (!p.seated) {
            ENTITY::FREEZE_ENTITY_POSITION(actor,TRUE);
            p.applied=0;
        } else if (applied) {
            p.applied=remote.sequence;
        }
        return;
    }
    // Release the previous seat before applying world-space movement on foot.
    vehicles.detachRemote(actor,local);
    if (p.seated) { ENTITY::FREEZE_ENTITY_POSITION(actor,TRUE); p.seated=false; }
    float t=std::min(1.0f,static_cast<float>(now-p.lastPacket)/snapshotMs);
    Vector3 pos{remote.x,remote.y,remote.z};
    float heading=remote.heading;
    if (previous.ready && previous.model==remote.model) {
        pos.x=previous.x+(remote.x-previous.x)*t;
        pos.y=previous.y+(remote.y-previous.y)*t;
        pos.z=previous.z+(remote.z-previous.z)*t;
        heading=previous.heading+std::remainder(remote.heading-previous.heading,6.28318530718f)*t;
    }
    ENTITY::SET_ENTITY_COORDS_NO_OFFSET(actor,pos,FALSE,FALSE,TRUE,0.0f);
    ENTITY::SET_ENTITY_HEADING(actor,heading);
    // A forwarded packet or even a successful spawn alone does not establish game sync.
    // Only acknowledge frames whose local replica is actually at the requested location.
    const auto applied=ENTITY::GET_ENTITY_COORDS(actor,FALSE);
    const float dx=applied.x-pos.x, dy=applied.y-pos.y, dz=applied.z-pos.z;
    p.applied=(dx*dx+dy*dy+dz*dz <= 1.0f) ? remote.sequence : 0;
}
void vehicleLoader() {
    for (;;) {
        if (activeInstance && channel!=INVALID_SOCKET) vehicles.loadNext();
        WAIT(0);
    }
}
void scriptMain() {
    if (getGameVersion()!=1794606036u || getHookVersion()<0x000601u) {
        logLine("GBT Co-op: unsupported game or ViceHook version"); return;
    }
    // Some legacy runners also load ViceHook's source ASI. Both copies may register,
    // but only one script per game process can own the socket or manipulate actors.
    wchar_t instanceName[72]{};
    swprintf_s(instanceName,L"Local\\GBTCooP-ActiveScript-%lu",GetCurrentProcessId());
    for (;;) {
        HANDLE candidate=CreateEventW(nullptr,TRUE,FALSE,instanceName);
        if (!candidate) { logLine("GBT Co-op: unable to claim a game session"); return; }
        if (GetLastError()!=ERROR_ALREADY_EXISTS) { activeInstance=candidate; break; }
        CloseHandle(candidate);
        WAIT(500);
    }
    if (!openNetwork()) {
        closeNetwork(); CloseHandle(activeInstance); activeInstance=nullptr;
        logLine("GBT Co-op: local UDP endpoint unavailable"); return;
    }
    logLine(settings.role==Role::host ? "GBT Co-op: hosting on loopback" : "GBT Co-op: connecting on loopback");
    Ped previousPlayer{};
    for (;;) {
        uint64_t now=GetTickCount64();
        Ped local=PLAYER::PLAYER_PED_ID();
        for (auto& peer: peers) {
            if (peer.current.author && now-peer.lastPacket>=timeoutMs) forget(peer,local);
        }
        if (settings.role==Role::host && destination.sin_port && now-lastGateway>=timeoutMs) destination={};
        receive(now,local);
        bool hasPlayer=local.valid() && ENTITY::DOES_ENTITY_EXIST(local);
        Ped activePlayer=hasPlayer ? local : Ped{};
        if (activePlayer!=previousPlayer) {
            resetCombatCapture(localCombat);
            clearReceivedHits(npcHits);
            previousPlayer=activePlayer;
        }
        bool maySpawn=true;
        const bool host=settings.role==Role::host;
        VehicleFrame vehicle{};
        std::array<VehiclePeerView,peerLimit> occupants{};
        size_t count=0;
        const Snapshot* hostState=nullptr;
        for (const auto& peer : peers) {
            const auto& remote=peer.current;
            if (!remote.author || !remote.ready) continue;
            occupants[count++]={remote.author,remote.session,remote.vehicle};
            if (remote.role==Role::host) hostState=&remote;
        }
        if (hasPlayer) {
            vehicle=vehicles.capture(local,ownAuthor,localSession);
            if (!host && hostState) {
                syncEnemy(encounter,hostState->enemy,local,now,maySpawn,hostState->sequence);
                syncHostHits(npcHits,hostState->hostHits,hostState->session,hostState->sequence,encounter,local,ownAuthor,now);
            } else if (!host) {
                clearEnemy(encounter,local);
                clearReceivedHits(npcHits);
            }
            auto authorOf = [](Ped target) -> uint64_t {
                for (const auto& peer : peers) if (peer.actor==target) return peer.current.author;
                return 0;
            };
            combatSample(localCombat,local,encounter,host,localSession,now,authorOf);
        } else {
            clearEnemy(encounter,local);
        }
        vehicles.update(hasPlayer ? local : Ped{},ownAuthor,localSession,vehicle,
                        occupants.data(),hasPlayer ? count : 0,now,maySpawn);
        for (size_t i=0;i<peers.size();++i) {
            Peer& peer=peers[(renderStart+i)%peers.size()];
            if (!peer.current.author) continue;
            if (hasPlayer) {
                render(peer,local,now,maySpawn);
                if (peer.applied==peer.current.sequence && peer.current.ready)
                    combatApply(peer.combat,peer.current.combat,peer.actor,local,ownAuthor,encounter,host,now,&npcHits,peer.current.author);
            }
            else if (peer.actor.valid()) removeActor(peer,local);
        }
        renderStart=(renderStart+1)%peers.size();
        if (destination.sin_port && now>=nextSend) {
            nextSend=now+snapshotMs;
            Snapshot packet{};
            packet.role=settings.role; packet.session=localSession;
            if (++outgoing==0) ++outgoing;
            packet.sequence=outgoing;
            if (hasPlayer && readPlayer(local,packet)) {
                packet.vehicle=vehicle;
                packet.combat=localCombat.frame;
                if (host) {
                    packet.enemy=nextEnemyFrame(encounter);
                    appendHostHits(npcHits,packet.hostHits,now);
                }
                size_t count=0;
                for (const Peer& p: peers) if (p.current.author && p.applied)
                    packet.applied[count++]={p.current.author,p.current.session,p.applied};
            }
            sendto(channel,reinterpret_cast<const char*>(&packet),sizeof(packet),0,
                   reinterpret_cast<const sockaddr*>(&destination),sizeof(destination));
        }
        WAIT(0);
    }
}


}

BOOL APIENTRY DllMain(HMODULE module,DWORD reason,LPVOID reserved) {
    if (reason==DLL_PROCESS_ATTACH) {
        char value[40]{};
        DWORD len=GetEnvironmentVariableA("GBT_COOP_SESSION",value,sizeof(value));
        if (len && len<sizeof(value) && config(value,settings)) {
            registered=true;
            scriptRegister(module,scriptMain);
            // A slow model must not block other models or the game's network/actor loop.
            for (int i=0; i<2; ++i) scriptRegister(module,vehicleLoader);
        }
    } else if (reason==DLL_PROCESS_DETACH && registered) {
        scriptUnregister(module);
        // Process exit releases sockets automatically. On SDK hot reload close our socket here.
        if (!reserved) {
            closeNetwork();
            if (activeInstance) CloseHandle(activeInstance);
        }
    }
    return TRUE;
}
