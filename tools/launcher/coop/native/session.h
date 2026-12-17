#pragma once
#include <cmath>
#include <cstddef>
#include <cstdint>
#include <cstring>
#include <limits>
#include "vehicle_state.h"
#include "combat.h"

namespace gbt {
enum class Role : uint8_t { host = 1, guest = 2 };
constexpr size_t peerLimit = 15;
constexpr uint64_t timeoutMs = 5000, snapshotMs = 100;

struct Applied {
    uint64_t author = 0;
    uint32_t session = 0, sequence = 0;
};
// The local bridge stamps author from verified Steam membership; the plugin never names its own user.
struct Snapshot {
    char magic[4] = {'G','B','T','3'};
    uint8_t version = 3, type = 1;
    Role role = Role::host;
    uint8_t ready = 0;
    uint32_t sequence = 0, session = 0;
    uint64_t model = 0;
    float x = 0, y = 0, z = 0, heading = 0;
    uint64_t author = 0;
    Applied applied[peerLimit]{};
    VehicleFrame vehicle{};
    CombatFrame combat{};
    HostEnemyFrame enemy{};
    // Only the recipient's bridge sets this value on the final loopback hop.
    uint64_t recipient = 0;
    HostHitFrame hostHits[8]{};
};
static_assert(sizeof(Snapshot) == 632 && offsetof(Snapshot, author) == 40 &&
              offsetof(Snapshot, applied) == 48 && offsetof(Snapshot, vehicle) == 288 &&
              offsetof(Snapshot, combat) == 344 && offsetof(Snapshot, enemy) == 384 &&
              offsetof(Snapshot, recipient) == 432 && offsetof(Snapshot, hostHits) == 440 &&
              std::numeric_limits<float>::is_iec559);
inline bool finitePosition(const Snapshot& s) {
    return std::isfinite(s.x) && std::isfinite(s.y) && std::isfinite(s.z) && std::isfinite(s.heading)
        && std::abs(s.x) <= 100000 && std::abs(s.y) <= 100000 && std::abs(s.z) <= 100000 && std::abs(s.heading) <= 7;
}
inline bool envelope(const Snapshot& s) {
    return !std::memcmp(s.magic,"GBT3",4) && s.version == 3 && s.author != 0 && s.recipient != 0 && s.author != s.recipient;
}
inline bool departure(const Snapshot& s) {
    if (!envelope(s) || s.type != 2) return false;
    Snapshot expected{};
    expected.type = 2;
    expected.role = static_cast<Role>(0);
    expected.author = s.author;
    expected.recipient = s.recipient;
    return !std::memcmp(&s,&expected,sizeof(s));
}
inline bool valid(const Snapshot& s, Role local) {
    if (!envelope(s) || s.type != 1 || (s.role != Role::host && s.role != Role::guest) ||
        (local == Role::host && s.role == Role::host) || s.ready > 1 || !s.sequence || !s.session || !finitePosition(s)) return false;
    if (!validVehicle(s.vehicle,s.session,s.ready!=0) || s.vehicle.owner==s.author ||
        !combatValid(s.combat) || (!(s.combat.flags & npcTarget) && s.combat.targetAuthor==s.author) ||
        !enemyValid(s.enemy,s.role==Role::host,s.session) || (!s.ready && (s.combat.flags || s.enemy.key))) return false;
    for (const auto& hit : s.hostHits)
        if (!hitValid(hit,s.role==Role::host && s.ready,s.session,s.author)) return false;
    for (size_t i=0; i<peerLimit; ++i) {
        const auto& a=s.applied[i];
        if (!a.author) { if (a.session || a.sequence) return false; continue; }
        if (!s.ready || !a.session || !a.sequence || a.author == s.author) return false;
        for (size_t j=0; j<i; ++j) if (s.applied[j].author == a.author) return false;
    }
    if (!s.ready) return !s.model && s.x == 0 && s.y == 0 && s.z == 0 && s.heading == 0;
    return s.model != 0;
}
inline bool newer(uint32_t incoming, uint32_t previous) {
    return incoming != previous && uint32_t(incoming-previous) < 0x80000000u;
}
struct Config { Role role=Role::host; uint16_t port=0; };
inline bool config(const char* text, Config& result) {
    if (!text) return false;
    Role role;
    if (!std::strncmp(text,"host:",5)) { role=Role::host; text+=5; }
    else if (!std::strncmp(text,"guest:",6)) { role=Role::guest; text+=6; }
    else return false;
    if (*text<'1' || *text>'9') return false;
    unsigned int port=0;
    for (;*text;++text) {
        if (*text<'0'||*text>'9') return false;
        port=port*10+(*text-'0');
        if (port>65535) return false;
    }
    result={role,static_cast<uint16_t>(port)};
    return true;
}
}
