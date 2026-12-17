// QA-only ASI. Load beside the unmodified product in an isolated host game.
// GBT_QA_ENCOUNTER names a marker file; the probe stays idle until it exists.
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include "../combat_game.h"
#include <cstdio>

namespace {
constexpr uint32_t duke=0x63701876;
// ViceHook v0.6.1 public menu/spawnlist.h kM221, an ambient beach pedestrian.
constexpr uint64_t beachPed=0x32EDCFD0174003E8ull;

bool projected(Vector3 pos,float& x,float& y) {
    alignas(16) float sx[4]{},sy[4]{};
    if (!GRAPHICS::GET_SCREEN_COORD_FROM_WORLD_COORD(pos,reinterpret_cast<Any>(sx),reinterpret_cast<Any>(sy)))
        return false;
    x=sx[0]; y=sy[0];
    return std::isfinite(x) && std::isfinite(y) && x>=0 && x<=1 && y>=0 && y<=1;
}

bool spawnPosition(Ped local, Vector3& best) {
    // Pick a ground-level point whose upper body projects near the actual
    // reticle. Avoid assuming the game's camera angle or Euler unit.
    const auto here=ENTITY::GET_ENTITY_COORDS(local,FALSE);
    float error=1.f;
    for (float radius : {5.f,8.f}) for (int i=0;i<48;++i) {
        const float angle=6.2831853f*i/48;
        Vector3 ground{here.x+radius*std::cos(angle),here.y+radius*std::sin(angle),here.z+.05f};
        auto body=ground; body.z+=.85f;
        float sx=0,sy=0;
        if (!projected(body,sx,sy)) continue;
        const float score=(sx-.5f)*(sx-.5f)+(sy-.5f)*(sy-.5f);
        if (score<error) { error=score; best=ground; }
    }
    return error<.035f;
}

void observe() {
    char marker[MAX_PATH]{}, trace[MAX_PATH]{}, session[64]{};
    if (!GetEnvironmentVariableA("GBT_QA_ENCOUNTER",marker,sizeof(marker)) ||
        !GetEnvironmentVariableA("GBT_COOP_SESSION",session,sizeof(session)) ||
        std::strncmp(session,"host:",5)!=0 || snprintf(trace,sizeof(trace),"%s.log",marker)>=int(sizeof(trace))) return;
    bool equipped=false, triedSpawn=false;
    uint64_t activeSince=0, next=0;
    Ped sample{};
    for (;;) {
        WAIT(0);
        auto now=GetTickCount64();
        if (now<next) continue;
        next=now+350;
        if (GetFileAttributesA(marker)==INVALID_FILE_ATTRIBUTES) continue;
        const Ped local=PLAYER::PLAYER_PED_ID();
        if (!gbt::existsPed(local) || PED::GET_VEHICLE_PED_IS_USING(local,FALSE).valid()) continue;
        FILE* out=nullptr;
        if (fopen_s(&out,trace,"a")!=0 || !out) continue;
        if (!activeSince) activeSince=now;
        if (!equipped) {
            equipped=WEAPON::HAS_PED_GOT_WEAPON(local,duke,0,FALSE) || giveWeapon(local,duke);
            if (equipped) WEAPON::SET_CURRENT_PED_WEAPON(local,duke,TRUE,0,FALSE,FALSE,0);
        }
        auto aim=gbt::currentAim();
        bool freeAim=PLAYER::IS_PLAYER_FREE_AIMING(PLAYER::GET_PLAYER_INDEX())!=FALSE;
        auto candidate=aim.valid() ? aim : sample;
        bool valid=gbt::existsPed(candidate);
        std::fprintf(out,"t=%llu duke=%d freeAim=%d aimCam=%d hasAim=%d targetIsTestPed=%d ordinary=%d "
                         "model=%016llX hp=%u canBeDamaged=%d\n",now,int(equipped),int(freeAim),int(CAM::IS_AIM_CAM_ACTIVE()),
                     int(aim.valid()),int(sample.valid() && aim==sample),int(valid && gbt::ordinaryEnemy(candidate,local)),
                     valid ? vh::invoke<uint64_t>(0x6DEF2C9A2589560Cull,candidate) : 0,
                     valid ? gbt::combatHealth(candidate) : 0,valid ? int(ENTITY::GET_ENTITY_CAN_BE_DAMAGED(candidate)) : 0);
        if (!triedSpawn && !aim.valid() && now-activeSince>=3000 && (freeAim || CAM::IS_AIM_CAM_ACTIVE())) {
            Vector3 ground{};
            if (spawnPosition(local,ground)) {
                triedSpawn=true;
                const bool ok=spawnPed(beachPed,ground,ENTITY::GET_ENTITY_HEADING(local),&sample)!=FALSE;
                std::fprintf(out,"QA ambient test pedestrian spawn=%d at %.3f %.3f %.3f\n",int(ok),ground.x,ground.y,ground.z);
                if (ok && gbt::existsPed(sample) && !PED::IS_PED_A_PLAYER(sample) && ENTITY::IS_ENTITY_A_MISSION_ENTITY(sample)) {
                    // Release only the fixture's own spawn to the game. The
                    // product independently re-checks eligibility when aimed.
                    Ped owned=sample;
                    ENTITY::SET_PED_AS_NO_LONGER_NEEDED(reinterpret_cast<Any>(&owned));
                    std::fprintf(out,"Released QA-created pedestrian; ordinaryAfterRelease=%d\n",int(gbt::ordinaryEnemy(sample,local)));
                }
            }
        }
        std::fclose(out);
    }
}
}
BOOL APIENTRY DllMain(HMODULE module,DWORD reason,LPVOID) {
    if (reason==DLL_PROCESS_ATTACH) scriptRegister(module,observe);
    if (reason==DLL_PROCESS_DETACH) scriptUnregister(module);
    return TRUE;
}
