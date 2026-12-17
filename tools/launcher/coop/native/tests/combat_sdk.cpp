#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#define VICEHOOK_BUILDING
#include "../combat_game.h"
#include <array>
#include <cassert>
#include <cstdio>
#include <cstring>
using namespace gbt;

namespace fixture {
struct Actor {
    bool exists=true, player=false, mission=false, dead=false;
    int hp=100;
    Hash weapon=0;
    Vector3 pos{};
};
std::array<Actor,64> actors{};
Ped me{1,1}, aim{}, guest{2,1}, ordinary{3,1}, scriptNpc{4,1};
constexpr Hash pistol=0x63701876;
bool firing=false, los=true;
int hits=0, deleted=0, spawned=0, equipped=0;
std::array<Ped,2> confirmedSources{};
uint64_t op, args[32], output[16];
unsigned n;
Ped entity(unsigned offset=0) {return {args[offset],args[offset+1]};}
template<class T> void put(T val) {std::memcpy(output,&val,sizeof(val));}
}
using namespace fixture;

VH_API void nativeInit(uint64_t id) {op=id;n=0;std::memset(args,0,sizeof(args));std::memset(output,0,sizeof(output));}
VH_API void nativePush64(uint64_t x) {assert(n<32);args[n++]=x;}
VH_API uint64_t* nativeCall() {
    auto ped=entity();
    Actor* a=ped.a < actors.size() ? &actors[ped.a] : nullptr;
    switch(op) {
        case 0xD1F0E9882BD42914ull: put(BOOL(a && ped.valid() && a->exists)); break;
        case 0x73934974EDACB3CBull: put(BOOL(a->player)); break;
        case 0x18AFB44582A4E077ull: put(BOOL(a->dead)); break;
        case 0x158C3F087DC97878ull: put(a->hp); break;
        case 0x742054EA53D89812ull: assert(ped!=me && !a->player); a->hp=int(args[2]); a->dead=!a->hp; break;
        case 0x74639FCA8E43717Cull: assert(ped!=me); a->dead=false; a->hp=1; break;
        case 0x465FE2ABC5781BB4ull: *reinterpret_cast<Hash*>(args[2])=a->weapon; put(BOOL(a->weapon)); break;
        case 0xA30CCB4C6C838EE9ull: put(BOOL(args[0]==pistol)); break;
        case 0xAB6883F352096D4Dull: assert(ped!=me); a->weapon=Hash(args[2]); break;
        case 0x770BD74372134FD0ull: put(BOOL(a->weapon==Hash(args[2]))); break;
        case 0x26A8372BB81C7A4Full: put(0); break;
        case 0xF47CF152597E83EEull: case 0x6637598F5199C222ull:
            assert(args[1] % 16 == 0); *reinterpret_cast<Ped*>(args[1])=aim; put(BOOL(aim.valid())); break;
        case 0x32F80E5ECB9E97D7ull: put(BOOL(firing)); break;
        case 0xB41E31626C906982ull: put(BOOL(aim.valid())); break;
        case 0xD225B15A307E896Eull: case 0x566D8862467FF9E2ull: put(TRUE); break;
        case 0xB24B442EEC7E6F09ull: put(BOOL(a->mission)); break;
        case 0x9959D871B7A60E03ull: put(FALSE); break;
        case 0x6DEF2C9A2589560Cull: put(uint64_t(0x1234567887654321ULL)); break;
        case 0x6C660BB25792A0F9ull: put(a->pos); break;
        case 0x91D0AAF83DCF226Aull: put(.15f); break;
        case 0xA44F6468DBED263Full: put(Vector3{1,0,0}); break;
        case 0xD2DC5E5303200848ull: put(BOOL(los)); break;
        case 0xEEBC537984918413ull: assert(ped==guest); put(BOOL(entity(2)==confirmedSources[0] || entity(2)==confirmedSources[1])); break;
        case 0xB23102F044E65382ull: assert(ped==guest); confirmedSources={}; break;
        case 0x29C0E72B968EA831ull: assert(ped!=scriptNpc && (ped==me || ped==ordinary));
            ++hits; a->hp=std::max(0,a->hp-int(args[2])); a->dead=!a->hp; break;
        case 0x3374F13934AF2850ull: put(FALSE); break;
        case 0x292E82253C0F6216ull: put(TRUE); break;
        case 0x9268240B607556B2ull: case 0xBA3B9AE430D463F9ull: case 0x294E68AB82610485ull: break;
        case 0x53E25C7ADC65CCAEull: std::memcpy(&a->pos,args+2,sizeof(Vector3)); break;
        case 0x066C9A3A33F10EBFull: { auto& victim=*reinterpret_cast<Ped*>(args[0]);
            assert(victim!=me && victim!=ordinary && victim.valid()); actors[victim.a].exists=false;
            victim={}; ++deleted; break; }
        case 0x0212658FF8DA5B33ull: break;
        default: std::fprintf(stderr,"unexpected native %llx\n",op); std::abort();
    }
    return output;
}
VH_API BOOL giveWeapon(Ped actor,uint32_t key) {assert(actor!=me && key==pistol); ++equipped; actors[actor.a].weapon=key; return TRUE;}
VH_API void drawRect(float,float,float,float,uint32_t) {}
VH_API BOOL spawnPed(uint64_t model,Vector3 pos,float,Ped* out) {
    assert(model==0x1234567887654321ULL);
    *out={uint64_t(40+spawned++),1}; actors[out->a].pos=pos; return TRUE;
}

void checkReturnFire() {
    Encounter host{}, guestEncounter{};
    constexpr uint32_t session=71;
    constexpr uint64_t recipient=22;
    const uint64_t key=(uint64_t(session)<<32) | 9;
    actors[ordinary.a].mission=false;
    auto& source=host.members[0]; source.actor=ordinary;
    source.frame.key=key; source.frame.weapon=pistol;
    host.members[1]=source;
    host.members[1].actor={10,1}; host.members[1].frame.key=key+1;
    auto& replica=guestEncounter.members[0];
    replica=source; replica.created=true; replica.actor={55,1};
    guestEncounter.members[1]=host.members[1]; guestEncounter.members[1].created=true;
    actors[55].pos={3,0,0}; actors[me.a].hp=100; actors[me.a].dead=false;

    CombatReplica view{};
    HostDamageEvents outgoing,receiver;
    HostHitFrame batch[8]{};
    syncHostHits(receiver,batch,session,1,guestEncounter,me,recipient,1000);
    actors[guest.a].hp=100;
    confirmNpcHit(outgoing,view,host,guest,me,recipient,2600);
    view.sampledHealth=true; view.previousHealth=100;
    confirmedSources[0]=ordinary;
    confirmNpcHit(outgoing,view,host,guest,me,recipient,2620);
    assert(!confirmedSources[0].valid()); // A hit without a health change cannot affect a later fall.
    actors[guest.a].hp=85;
    confirmNpcHit(outgoing,view,host,guest,me,recipient,2650);
    assert(!outgoing.issued); // A health decrement alone has no confirmed attacker.
    confirmedSources={ordinary,host.members[1].actor};
    confirmNpcHit(outgoing,view,host,guest,me,recipient,2700); assert(!outgoing.issued);
    confirmedSources[0]=ordinary;
    confirmNpcHit(outgoing,view,host,guest,me,recipient,2800);
    assert(outgoing.issued==1 && !confirmedSources[0].valid());
    confirmedSources[0]=host.members[1].actor;
    confirmNpcHit(outgoing,view,host,guest,me,recipient,2820);
    assert(outgoing.issued==2); // Two distinct, individually attributed NPCs.
    appendHostHits(outgoing,batch,2850);
    assert(batch[0].event==1 && batch[1].event==2 && !batch[2].event);
    assert(hitValid(batch[0],true,session,11) && !hitValid(batch[0],false,session,11));
    assert(!hitValid(batch[0],true,session,recipient) && !hitValid(batch[0],true,99,11));
    std::swap(batch[0],batch[1]); batch[2]=batch[0]; // duplicate and reordering in same packet
    syncHostHits(receiver,batch,session,2,guestEncounter,me,recipient,2900);
    assert(actors[me.a].hp==70);
    syncHostHits(receiver,batch,session,3,guestEncounter,me,recipient,3000);
    assert(actors[me.a].hp==70);
    batch[0].event=3; los=false;
    syncHostHits(receiver,batch,session,4,guestEncounter,me,recipient,3100);
    los=true; syncHostHits(receiver,batch,session,5,guestEncounter,me,recipient,3200);
    assert(actors[me.a].hp==70); // Blocked hit stays consumed.
    clearReceivedHits(receiver);
    syncHostHits(receiver,batch,session,6,guestEncounter,me,recipient,3400);
    syncHostHits(receiver,batch,session,7,guestEncounter,me,recipient,4900);
    assert(actors[me.a].hp==70);
    HostHitFrame expired[8]{};
    appendHostHits(outgoing,expired,4900);
    assert(!expired[0].event); // Host stops resending, regardless of the rotating NPC snapshot.
    std::puts("PASS confirmed host NPC strikes: real health samples, source attribution, two sources, recipient, LOS, reorder/replay, lease and rejoin");
}

int main() {
    actors[me.a].player=true; actors[me.a].weapon=pistol;
    actors[me.a].pos={6,0,0}; actors[guest.a].pos={0,0,0};
    actors[ordinary.a].pos={5,0,0}; actors[scriptNpc.a].mission=true;
    const auto lookup=[](Ped p){return p==guest ? uint64_t(22) : 0;};
    CombatCapture local{};
    Encounter host{};
    aim=scriptNpc;
    combatSample(local,me,host,true,71,1000,lookup);
    assert(!nextEnemyFrame(host).key && combatValid(local.frame));
    aim=ordinary; firing=true;
    combatSample(local,me,host,true,71,1150,lookup);
    auto enemyFrame=nextEnemyFrame(host);
    assert(enemyFrame.key && enemyValid(enemyFrame,true,71) && !enemyValid(enemyFrame,false,71));
    assert((local.frame.flags & npcTarget) && local.frame.targetAuthor==enemyFrame.key && combatValid(local.frame));
    auto originalKey=enemyFrame.key;
    CombatReplica view{};
    CombatFrame remote{}; remote.flags=sampled; remote.health=100; remote.weapon=pistol;
    constexpr uint64_t ownId=11;
    combatApply(view,remote,guest,me,ownId,host,true,1500);
    remote.shot=1; remote.shotWeapon=pistol; remote.targetAuthor=originalKey;
    remote.aimX=1; remote.flags|=freshShot|npcTarget;
    combatApply(view,remote,guest,me,ownId,host,true,1700);
    assert(actors[ordinary.a].hp==85 && hits==1);
    combatApply(view,remote,guest,me,ownId,host,true,1900);
    assert(hits==1);
    remote.flags &= ~npcTarget; remote.targetAuthor=ownId;
    remote.shot=2; los=false;
    combatApply(view,remote,guest,me,ownId,host,true,2100);
    los=true; combatApply(view,remote,guest,me,ownId,host,true,2120); assert(hits==1);
    remote.shot=3; remote.aimX=-1;
    combatApply(view,remote,guest,me,ownId,host,true,2300); assert(hits==1);
    remote.shot=4; remote.aimX=1; remote.targetAuthor=77;
    combatApply(view,remote,guest,me,ownId,host,true,2500); assert(hits==1);
    remote.shot=5; remote.targetAuthor=ownId; remote.flags &= ~freshShot;
    combatApply(view,remote,guest,me,ownId,host,true,2700); assert(hits==1);
    remote.shot=6; remote.flags |= freshShot;
    combatApply(view,remote,guest,me,ownId,host,true,3000);
    assert(actors[me.a].hp==85 && hits==2);
    remote.shot=7; combatApply(view,remote,guest,me,ownId,host,true,3010); assert(hits==2);
    remote.shot=8; remote.flags |= dead; remote.health=0;
    combatApply(view,remote,guest,me,ownId,host,true,3200); assert(actors[guest.a].dead && hits==2);
    remote.flags=sampled; remote.health=98;
    combatApply(view,remote,guest,me,ownId,host,true,3500);
    assert(!actors[guest.a].dead && actors[guest.a].hp==98);
    remote.flags |= freshShot; remote.shot=9;
    CombatReplica newPeer{};
    combatApply(newPeer,remote,guest,me,ownId,host,true,4000); assert(hits==2);
    aim=guest; combatSample(local,me,host,true,71,4200,lookup);
    assert(!(local.frame.flags&npcTarget) && local.frame.targetAuthor==22 && combatValid(local.frame));
    enemyFrame=nextEnemyFrame(host);
    assert(enemyFrame.key==originalKey && enemyFrame.health==85);
    // A guest's reserved NPC key must not select an arbitrary ordinary ped.
    remote.targetAuthor=originalKey+1; remote.flags|=npcTarget; remote.shot=10;
    combatApply(view,remote,guest,me,ownId,host,true,4300); assert(hits==2);
    bool budget=true; Encounter replica{};
    syncEnemy(replica,enemyFrame,me,4400,budget,80);
    auto* remoteNpc=enemyByKey(replica,originalKey);
    assert(remoteNpc && remoteNpc->created && actors[remoteNpc->actor.a].hp==85);
    remote.targetAuthor=originalKey; ++remote.shot;
    combatApply(view,remote,guest,me,ownId,replica,false,4550); assert(hits==2);
    ++remote.shot; remote.aimX=std::nanf(""); assert(!combatValid(remote));
    // A source that later becomes a mission entity is dropped immediately.
    actors[ordinary.a].mission=true; aim={}; firing=false;
    combatSample(local,me,host,true,71,4870,lookup);
    assert(!nextEnemyFrame(host).key && actors[ordinary.a].exists);
    syncEnemy(replica,{},me,4900,budget,90); assert(!enemyByKey(replica,originalKey) && deleted==1);
    // Populate eight distinct enemies, including shared models. Select by key and
    // replicate health across all interested peers without rebinding the other seven.
    std::array<uint64_t,encounterSlots> keys{};
    std::array<Ped,encounterSlots> remotes{};
    for (size_t i=0;i<encounterSlots;++i) {
        aim={10+i,1}; actors[aim.a].pos={float(10+i),0,0}; actors[aim.a].hp=100-int(i);
        combatSample(local,me,host,true,71,5200+i*200,lookup);
        keys[i]=enemyByActor(host,aim)->frame.key;
    }
    std::array<bool,encounterSlots> seen{};
    for (size_t i=0;i<encounterSlots;++i) {
        budget=true;
        auto f=nextEnemyFrame(host);
        auto idx=std::find(keys.begin(),keys.end(),f.key)-keys.begin();
        assert(idx<encounterSlots && !seen[idx]); seen[idx]=true;
        syncEnemy(replica,f,me,7500+i*110,budget,100+uint32_t(i));
        const auto* roomActor=enemyByKey(replica,f.key); assert(roomActor && roomActor->created);
        remotes[idx]=roomActor->actor; assert(actors[remotes[idx].a].hp==f.health);
    }
    // A ninth opponent cannot steal a live slot. Drop one host NPC, keep it untouched,
    // and verify slot reuse retires its replica and ignores its old network identity.
    aim={25,1}; combatSample(local,me,host,true,71,8700,lookup); assert(!enemyByActor(host,aim));
    actors[12].mission=true;
    combatSample(local,me,host,true,71,8900,lookup);
    auto replacement=enemyByActor(host,aim); assert(replacement && replacement->frame.key!=keys[2]);
    assert(!enemyByKey(host,keys[2]) && actors[12].exists);
    budget=true; syncEnemy(replica,replacement->frame,me,9000,budget,112);
    assert(!enemyByKey(replica,keys[2]) && !actors[remotes[2].a].exists);
    for (size_t i=0;i<encounterSlots;++i) if(i!=2) assert(enemyByKey(replica,keys[i])->actor==remotes[i]);
    // Repeated processing of the same network snapshot cannot extend a replica's lease.
    syncEnemy(replica,replacement->frame,me,14000,budget,112);
    for (const auto& slot:replica.members) assert(!slot.actor.valid());
    clearEnemy(host,me);
    for(size_t i=0;i<encounterSlots;++i) assert(actors[10+i].exists);
    auto lastShot=local.sequence;
    resetCombatCapture(local);
    assert(!local.frame.shot && !local.frame.targetAuthor && combatValid(local.frame));
    firing=true; aim=guest;
    combatSample(local,me,host,true,71,14300,lookup);
    assert(local.frame.shot==lastShot+1 && local.frame.targetAuthor==22);
    std::puts("PASS eight independent ordinary NPCs, capacity, slot reuse, target revisions and timeout cleanup");
    std::puts("PASS PvP ray/LOS/rate/replica authority, co-op NPC host damage, clone reconciliation, death, respawn, and mission-entity exclusion");
    checkReturnFire();
}
