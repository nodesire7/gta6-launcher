// A disposable SDK host with independently observable entity handles. Players can share the same model.
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#define VICEHOOK_BUILDING
#include "main.h"
#include <algorithm>
#include <array>
#include <cmath>
#include <cstring>

namespace {
struct Script { HMODULE module=nullptr; void (*main)()=nullptr; void* fiber=nullptr; };
std::array<Script,6> scripts{};
void* caller=nullptr;
uint64_t native=0, cells[16]{}, result[16]{};
unsigned count=0, frames=0;
const uint64_t modelBase=0x8877665544332200ull;
const Entity local{1,11};
struct Replica {
    Ped handle{};
    int owner=0;
    Vector3 applied{};
    bool moved=false;
};
std::array<Replica,15> actors{};
int player=0, modelStyle=0, spawns=0, writes=0, deletes=0, faults=0, reject=0, activeScripts=0;
bool localReady=true;
Entity entity() { return {cells[0],cells[1]}; }
Replica* find(Entity handle) {
    if (!handle.valid()) return nullptr;
    auto i=std::find_if(actors.begin(),actors.end(),[&](const Replica& a){return a.handle==handle;});
    return i==actors.end() ? nullptr : &*i;
}
bool combatFixture=false;
int coordinateOwner(float x) { return static_cast<int>(std::floor(x/(combatFixture ? 4.0f : 1000.0f))); }
template<class T> void reply(T value) { std::memcpy(result,&value,sizeof(value)); }
VOID WINAPI run(void* item) { static_cast<Script*>(item)->main(); for (;;) SwitchToFiber(caller); }
}

#include "mock_vehicles.inc"
#include "mock_combat.inc"

VH_API void scriptRegister(HMODULE module,void(*entry)()) {
    for (auto& s:scripts) if (!s.module) { s.module=module; s.main=entry; return; }
    ++faults;
}
VH_API void scriptUnregister(HMODULE module) {for (auto& s:scripts) if (s.module==module) s={};}
VH_API void scriptWait(DWORD) {SwitchToFiber(caller);}
VH_API uint32_t getGameVersion() {return 1794606036;}
VH_API uint32_t getHookVersion() {return 0x601;}
VH_API void logLine(const char* message) {
    if (strstr(message,"hosting on loopback") || strstr(message,"connecting on loopback")) ++activeScripts;
}
VH_API BOOL giveWeapon(Ped ped,uint32_t weapon) {return !combatFixture || equipFixtureWeapon(ped,weapon);}
VH_API void drawRect(float,float,float,float,uint32_t) {if (combatFixture) ++tracerDots;}
VH_API void nativeInit(uint64_t id) {native=id;count=0;std::memset(cells,0,sizeof(cells));}
VH_API void nativePush64(uint64_t arg) { if(count<16) cells[count++]=arg; else ++faults; }
VH_API uint64_t* nativeCall() {
    std::memset(result,0,sizeof(result));
    if (vehicleFixtureCall()) return result;
    if (combatFixture && combatFixtureCall()) return result;
    Replica* actor=find(entity());
    switch(native) {
        case 0x26A8372BB81C7A4Full: case 0xF47CF152597E83EEull:
        case 0x6637598F5199C222ull: case 0xB41E31626C906982ull:
        case 0x32F80E5ECB9E97D7ull: case 0x18AFB44582A4E077ull:
        case 0x465FE2ABC5781BB4ull: case 0xB23102F044E65382ull: break;
        case 0x158C3F087DC97878ull: reply(100); break;
        case 0x6471F11FF69D8A77ull: if (localReady) reply(local); break;
        case 0xD1F0E9882BD42914ull: reply(BOOL((localReady && entity()==local) || actor)); break;
        case 0x73934974EDACB3CBull: reply(BOOL(entity()==local)); break;
        case 0x6DEF2C9A2589560Cull: if (entity()==local) reply(modelBase+modelStyle); else ++faults; break;
        case 0x6C660BB25792A0F9ull:
            if (actor) reply(actor->applied);
            else if (entity()==local) reply(Vector3{1000.0f*player+(frames%8000)*.04f,12.0f,18.5f});
            else ++faults;
            break;
        case 0x91D0AAF83DCF226Aull: reply(.15f); break;
        case 0x292E82253C0F6216ull: reply(BOOL(cells[0]>=modelBase && cells[0]<=modelBase+3)); break;
        case 0x9268240B607556B2ull: case 0xF6BAC47309907DF6ull: case 0x294E68AB82610485ull: case 0xBA3B9AE430D463F9ull:
            if (!actor) ++faults;
            break;
        case 0x53E25C7ADC65CCAEull: {
            Vector3 pos{}; std::memcpy(&pos,cells+2,sizeof(pos));
            if (!actor || coordinateOwner(pos.x)!=actor->owner || std::abs(pos.y-12.0f)>.001f) {++faults; break;}
            ++writes;
            if (reject!=actor->owner) {
                if (std::abs(pos.x-actor->applied.x)>.001f && actor->applied.x!=0) actor->moved=true;
                actor->applied=pos;
            }
            break;
        }
        case 0x066C9A3A33F10EBFull: {
            Ped* handle=reinterpret_cast<Ped*>(cells[0]);
            Replica* old=handle ? find(*handle) : nullptr;
            if (!old) ++faults;
            else { *old={}; *handle={}; ++deletes; }
            break;
        }
        default: ++faults;
    }
    return result;
}
VH_API BOOL spawnPed(uint64_t model,Vector3 pos,float,Ped* out) {
    if (combatFixture && model>=firstNpcModel && model<firstNpcModel+2) return spawnFixtureNpc(model,pos,out);
    int owner=coordinateOwner(pos.x);
    if (owner<1 || owner>17 || owner==player || model<modelBase || model>modelBase+3 || !out ||
        std::any_of(actors.begin(),actors.end(),[&](const Replica& a){return a.owner==owner;})) {
        ++faults; return FALSE;
    }
    for (auto& a: actors) if (!a.owner) {
        a.handle={static_cast<uint64_t>(2+spawns),static_cast<uint64_t>(20+spawns)};
        a.owner=owner; *out=a.handle; ++spawns; return TRUE;
    }
    ++faults; return FALSE;
}
VH_API int testRegistered() {return static_cast<int>(std::count_if(scripts.begin(),scripts.end(),[](const Script& s){return s.module!=nullptr;}));}
VH_API void testStart(int id) {
    player=id; caller=ConvertThreadToFiber(nullptr);
    wchar_t enabled[2]{};
    if (GetEnvironmentVariableW(L"GBT_COMBAT_FIXTURE",enabled,2)==1 && enabled[0]==L'1') startCombatFixture();
    for (auto& s:scripts) if (s.module) s.fiber=CreateFiber(0,run,&s);
}
VH_API void testStep() {++frames; for (auto& s:scripts) if (s.fiber) SwitchToFiber(s.fiber);}
VH_API void testPlayer(int ready) {localReady=!!ready;}
VH_API void testModel(int style) {modelStyle=style;}
VH_API void testReject(int id) {reject=id;}
VH_API void testStats(int* out) {
    int activeMask=0, movedMask=0;
    for (const auto& a: actors) if (a.owner) {
        activeMask|=1<<(a.owner-1);
        if (a.moved) movedMask|=1<<(a.owner-1);
    }
    out[0]=spawns;out[1]=writes;out[2]=deletes;out[3]=faults;out[4]=activeMask;out[5]=movedMask;out[6]=activeScripts;
}
