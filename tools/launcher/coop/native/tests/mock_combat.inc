#pragma once
// Close-range game objects for the cross-process room. Each SDK host owns its
// player, the room host owns two real test NPCs, and guests own only their copies.
namespace {
constexpr uint64_t firstNpcModel=modelBase+11;
constexpr uint32_t sidearm=0x63701876;
struct CombatEntity {
    int hp=100;
    uint32_t weapon=0;
    unsigned damageSources=0;
    Ped lastSource{};
    unsigned returnedNpcHits=0;
};
struct CombatNpc {
    CombatEntity state{};
    Ped handle{};
    Vector3 pos{};
    bool exists=false;
};
std::array<CombatEntity,17> fighters{};
std::array<CombatNpc,2> npcFixture{};
int aimOwner=0, tracerDots=0;
bool firing=false;

void startCombatFixture() {
    combatFixture=true;
    fighters[player].weapon=sidearm;
    for (size_t i=0;i<npcFixture.size();++i) {
        auto& npc=npcFixture[i];
        npc.handle={uint64_t(40000+100*player+i),281};
        npc.exists=player==1;
        if (npc.exists) npc.state.weapon=sidearm;
        npc.pos={6.f+float(i)*8,18.f,18.5f};
    }
}
CombatNpc* fixtureNpc(Ped p) {
    for (auto& npc:npcFixture) if (npc.exists && npc.handle==p) return &npc;
    return nullptr;
}
CombatEntity* fighterState(Ped p) {
    if (p==local) return &fighters[player];
    if (auto* r=find(p)) return &fighters[r->owner];
    if (auto* npc=fixtureNpc(p)) return &npc->state;
    return nullptr;
}
Ped fixtureAim() {
    if (aimOwner<0 && aimOwner>=-int(npcFixture.size())) {
        auto& npc=npcFixture[-aimOwner-1];
        if (npc.exists) return npc.handle;
    }
    for (const auto& r:actors) if (aimOwner && r.owner==aimOwner) return r.handle;
    return {};
}
BOOL spawnFixtureNpc(uint64_t model,Vector3 pos,Ped* out) {
    auto& npc=npcFixture[size_t(model-firstNpcModel)];
    if (player==1 || !out || npc.exists) { ++faults; return FALSE; }
    npc.exists=true; npc.state={}; npc.pos=pos; *out=npc.handle; return TRUE;
}
BOOL equipFixtureWeapon(Ped ped,uint32_t weapon) {
    auto* state=fighterState(ped);
    if (!state || ped==local || weapon!=sidearm) { ++faults; return FALSE; }
    state->weapon=weapon; return TRUE;
}
bool combatFixtureCall() {
    auto ped=entity();
    auto* state=fighterState(ped);
    auto* npc=fixtureNpc(ped);
    switch(native) {
    case 0xD1F0E9882BD42914ull: if (!npc) return false; reply(TRUE); break;
    case 0xD225B15A307E896Eull: case 0x566D8862467FF9E2ull: reply(BOOL(state != nullptr)); break;
    case 0xB24B442EEC7E6F09ull: case 0x9959D871B7A60E03ull: reply(FALSE); break;
    case 0x73934974EDACB3CBull: if (!npc) return false; reply(FALSE); break;
    case 0x6DEF2C9A2589560Cull: if (!npc) return false; reply(firstNpcModel+uint64_t(npc-npcFixture.data())); break;
    case 0x6C660BB25792A0F9ull:
        if (npc) reply(npc->pos);
        else if (ped==local) reply(Vector3{4.f*player+.01f*(frames%20),12.f,18.5f});
        else return false;
        break;
    case 0x292E82253C0F6216ull:
        if (cells[0]<firstNpcModel || cells[0]>=firstNpcModel+2) return false;
        reply(TRUE); break;
    case 0x26A8372BB81C7A4Full: reply(0); break;
    case 0xB41E31626C906982ull: reply(BOOL(fixtureAim().valid())); break;
    case 0xF47CF152597E83EEull: case 0x6637598F5199C222ull: {
        Ped aim=fixtureAim(); *reinterpret_cast<Ped*>(cells[1])=aim; reply(BOOL(aim.valid())); break;
    }
    case 0x32F80E5ECB9E97D7ull: reply(BOOL(ped==local && firing)); break;
    case 0x18AFB44582A4E077ull: reply(BOOL(state && state->hp==0)); break;
    case 0x158C3F087DC97878ull: reply(state ? state->hp : 0); break;
    case 0x465FE2ABC5781BB4ull:
        *reinterpret_cast<uint32_t*>(cells[2])=state ? state->weapon : 0;
        reply(BOOL(state && state->weapon)); break;
    case 0xA30CCB4C6C838EE9ull: reply(BOOL(cells[0]==sidearm)); break;
    case 0x770BD74372134FD0ull: reply(BOOL(state && state->weapon==cells[2])); break;
    case 0xAB6883F352096D4Dull: equipFixtureWeapon(ped,uint32_t(cells[2])); break;
    case 0x0212658FF8DA5B33ull: break;
    case 0x742054EA53D89812ull: case 0x74639FCA8E43717Cull:
        if (!state || ped==local || (npc && player==1)) { ++faults; break; }
        state->hp=native==0x742054EA53D89812ull ? int(cells[2]) : 1;
        break;
    case 0xA44F6468DBED263Full: reply(Vector3{1,0,0}); break;
    case 0xD2DC5E5303200848ull: reply(TRUE); break;
    case 0xB23102F044E65382ull:
        if (!state || !find(ped) || player!=1) ++faults;
        else state->lastSource={};
        break;
    case 0xEEBC537984918413ull: {
        const Ped source{cells[2],cells[3]};
        if (!state || !find(ped) || !fixtureNpc(source) || player!=1) ++faults;
        else reply(BOOL(source==state->lastSource));
        break;
    }
    case 0x29C0E72B968EA831ull: {
        Ped source{cells[4],cells[5]};
        auto* sender=find(source);
        if (auto* attacker=fixtureNpc(source); attacker && player!=1 && ped==local && cells[2]==15 && cells[7]==sidearm) {
            state->hp=std::max(0,state->hp-15);
            ++state->returnedNpcHits;
            break;
        }
        if (!sender || !state || (ped!=local && (!npc || player!=1)) || cells[2]!=15 || cells[7]!=sidearm) {
            ++faults; break;
        }
        state->hp=std::max(0,state->hp-int(cells[2]));
        state->damageSources |= 1u << (sender->owner-1);
        break;
    }
    case 0x3374F13934AF2850ull:
        *reinterpret_cast<float*>(cells[2])=.4f; *reinterpret_cast<float*>(cells[3])=.6f;
        reply(TRUE); break;
    case 0x9268240B607556B2ull: case 0xBA3B9AE430D463F9ull:
    case 0x294E68AB82610485ull: case 0x53E25C7ADC65CCAEull:
        if (!npc) return false;
        if (player==1) { ++faults; break; }
        if (native==0x53E25C7ADC65CCAEull) std::memcpy(&npc->pos,cells+2,sizeof(npc->pos));
        break;
    case 0x066C9A3A33F10EBFull: {
        auto* handle=reinterpret_cast<Ped*>(cells[0]);
        auto* copy=handle ? fixtureNpc(*handle) : nullptr;
        if (!copy) return false;
        if (player==1) { ++faults; break; }
        copy->exists=false; *handle={}; break;
    }
    default: return false;
    }
    return true;
}
}

VH_API void testCombatAim(int target,int shooting) { aimOwner=target; firing=shooting!=0; }
VH_API void testCombatRespawn() { fighters[player].hp=100; }
// Simulate a game-confirmed hit from an original host NPC against a proxy.
// A zero source simulates unconfirmed damage such as a world collision.
VH_API void testNpcReturnFire(int source,int victim) {
    if (player!=1 || source<0 || source>2 || victim<2 || victim>16) { ++faults; return; }
    auto& proxy=fighters[victim];
    proxy.hp=std::max(0,proxy.hp-15);
    proxy.lastSource=source ? npcFixture[source-1].handle : Ped{};
}
VH_API void testCombatStats(int target,int* out) {
    for (size_t i=0;i<npcFixture.size();++i) {
        out[i]=npcFixture[i].exists ? npcFixture[i].state.hp : -1;
        out[3+i]=npcFixture[i].state.damageSources;
    }
    out[2]=fighters[target].hp;
    out[5]=fighters[target].damageSources;
    out[6]=faults;
    out[7]=tracerDots;
    out[8]=fighters[target].returnedNpcHits;
}
