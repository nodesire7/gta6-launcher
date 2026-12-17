#pragma once

#include <algorithm>
#include <cmath>
#include <cstddef>
#include <cstdint>

namespace gbt {

enum CombatFlags : uint32_t {
    sampled = 1, dead = 2, aiming = 4, npcTarget = 8, freshShot = 16
};

struct CombatFrame {
    uint32_t weapon = 0, health = 0, flags = 0, shot = 0;
    uint64_t targetAuthor = 0;
    float aimX = 0, aimY = 0, aimZ = 0;
    uint32_t shotWeapon = 0;
};
static_assert(sizeof(CombatFrame) == 40 && offsetof(CombatFrame, shotWeapon) == 36);

struct HostEnemyFrame {
    uint64_t key = 0, model = 0;
    float x = 0, y = 0, z = 0, heading = 0;
    uint32_t health = 0, flags = 0, weapon = 0, reserved = 0;
};
static_assert(sizeof(HostEnemyFrame) == 48 && offsetof(HostEnemyFrame, flags) == 36);

struct HostHitFrame {
    uint64_t enemy=0, victim=0;
    uint32_t event=0, weapon=0;
};
static_assert(sizeof(HostHitFrame)==24 && offsetof(HostHitFrame,event)==16);
inline bool hitValid(const HostHitFrame& f, bool host, uint32_t session, uint64_t author) {
    if (!f.enemy) return !f.victim && !f.event && !f.weapon;
    return host && session && f.enemy>>32==session && uint32_t(f.enemy)!=0 &&
           f.victim && f.victim!=author && f.event && f.weapon;
}

inline bool combatValid(const CombatFrame& f) {
    if (f.flags & ~31u || f.health > 65535 || !std::isfinite(f.aimX) ||
        !std::isfinite(f.aimY) || !std::isfinite(f.aimZ)) return false;
    if (!(f.flags & sampled) && (f.flags || f.health || f.weapon || f.shot)) return false;
    const float len = f.aimX*f.aimX + f.aimY*f.aimY + f.aimZ*f.aimZ;
    if (!f.shot) return !f.targetAuthor && !f.shotWeapon && !len && !(f.flags & (npcTarget | freshShot));
    return f.shotWeapon && len >= .98f && len <= 1.02f && (!(f.flags & npcTarget) || f.targetAuthor);
}
inline bool enemyValid(const HostEnemyFrame& f, bool host, uint32_t session) {
    if (!f.key) return !f.model && f.x == 0 && f.y == 0 && f.z == 0 && f.heading == 0 &&
                       !f.health && !f.flags && !f.weapon && !f.reserved;
    return host && f.key >> 32 == session && uint32_t(f.key) != 0 && f.model &&
           (f.flags == sampled || f.flags == (sampled | dead)) && f.health <= 65535 &&
           std::abs(f.x) <= 100000 && std::abs(f.y) <= 100000 && std::abs(f.z) <= 100000 &&
           std::abs(f.heading) <= 7 && !f.reserved;
}

// All measurements and permitted damage are evaluated on the victim/host's game.
inline bool hitRay(float x, float y, float z, const CombatFrame& f) {
    const float distanceSq = x*x + y*y + z*z;
    if (!std::isfinite(distanceSq) || distanceSq > 180.f*180.f || distanceSq < .01f) return false;
    const float axisSq = f.aimX*f.aimX + f.aimY*f.aimY + f.aimZ*f.aimZ;
    if (!(axisSq >= .98f && axisSq <= 1.02f)) return false;
    const float projected = x*f.aimX + y*f.aimY + z*f.aimZ;
    return projected > 0 && distanceSq - projected*projected/axisSq <= 1.5f*1.5f;
}
}
