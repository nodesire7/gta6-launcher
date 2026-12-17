#pragma once
#include <array>
#include "combat.h"
#include "natives.h"

namespace gbt {

struct CombatCapture {
    CombatFrame frame{};
    uint32_t sequence = 0;
    uint64_t nextRead = 0, nextShot = 0, freshUntil = 0;
};

inline void resetCombatCapture(CombatCapture& value) {
    uint32_t sequence=value.sequence;
    value={};
    value.sequence=sequence;
}

struct CombatReplica {
    Ped bound{};
    bool haveBaseline = false;
    uint32_t lastShot = 0, equipped = 0;
    uint64_t nextDamage = 0, nextStats = 0, nextEquip = 0, flashUntil = 0;
    Vector3 tracerFrom{}, tracerDirection{};
    bool sampledHealth=false;
    uint32_t previousHealth=0;
};

constexpr size_t encounterSlots = 8;
constexpr uint64_t enemyLease = 4200;
struct EnemySlot {
    HostEnemyFrame frame{};
    Ped actor{};
    bool created = false;
    uint64_t lastEngaged = 0, nextSpawn = 0, deadSince = 0, received = 0;
    CombatReplica presentation{};
};

struct Encounter {
    std::array<EnemySlot,encounterSlots> members{};
    uint32_t generation = 0, lastSequence = 0;
    size_t cursor = 0, spawnCursor = 0;
};

constexpr uint64_t returnHitLease=1400;
struct HostDamageEvents {
    struct Queued { HostHitFrame hit{}; uint64_t expires=0; };
    std::array<Queued,128> queued{};
    size_t write=0, send=0;
    uint32_t issued=0;
    std::array<uint64_t,encounterSlots> sourceCooldown{};
    uint32_t session=0, packet=0, latest=0;
    std::array<uint32_t,128> consumed{};
    uint64_t acceptAfter=0;
};

inline void clearReceivedHits(HostDamageEvents& s) {
    s.session=0; s.packet=0; s.latest=0; s.consumed.fill(0); s.acceptAfter=0;
}

inline void appendHostHits(HostDamageEvents& s, HostHitFrame (&out)[8], uint64_t now) {
    size_t used=0;
    for (size_t n=0; n<s.queued.size() && used<8; ++n) {
        auto& entry=s.queued[s.send];
        s.send=(s.send+1)%s.queued.size();
        if (entry.hit.event && entry.expires>now) out[used++]=entry.hit;
    }
}

inline const EnemySlot* enemyByActor(const Encounter& e, Ped actor) {
    if (!actor.valid()) return nullptr;
    for (const auto& slot : e.members) if (slot.frame.key && slot.actor == actor) return &slot;
    return nullptr;
}

inline const EnemySlot* enemyByKey(const Encounter& e, uint64_t key) {
    if (!key) return nullptr;
    const auto& slot=e.members[(key-1) % encounterSlots];
    return slot.frame.key == key ? &slot : nullptr;
}

inline HostEnemyFrame nextEnemyFrame(Encounter& e) {
    // One fixed-size slot per transmitted game snapshot. Skip unused entries.
    for (size_t i=0; i<e.members.size(); ++i) {
        auto& slot=e.members[e.cursor];
        e.cursor=(e.cursor+1) % e.members.size();
        if (slot.frame.key) return slot.frame;
    }
    return {};
}

inline bool existsPed(Ped ped) { return ped.valid() && ENTITY::DOES_ENTITY_EXIST(ped); }

inline uint32_t combatHealth(Ped ped) {
    return static_cast<uint32_t>(std::clamp(ENTITY::GET_ENTITY_HEALTH(ped), 0, 65535));
}

inline uint32_t combatWeapon(Ped ped) {
    // Native out parameters have script-cell storage; only the weapon hash is used.
    alignas(16) uint64_t key[2]{};
    if (!WEAPON::GET_CURRENT_PED_WEAPON(ped, reinterpret_cast<Any>(key), 0, FALSE)) return 0;
    auto hash = static_cast<uint32_t>(key[0]);
    return hash && WEAPON::IS_WEAPON_VALID(hash) ? hash : 0;
}

inline Ped currentAim() {
    // The public SDK models output ped/entity references as two 64-bit VM cells.
    // These two natives receive one pointer cell. Keep the referenced cells aligned.
    alignas(16) Ped target{};
    static_assert(sizeof(target)==2*sizeof(uint64_t));
    int player = PLAYER::GET_PLAYER_INDEX();
    if (!PLAYER::GET_ENTITY_PLAYER_IS_FREE_AIMING_AT(player, reinterpret_cast<Any>(&target)) &&
        !PLAYER::GET_PLAYER_TARGET_ENTITY(player, reinterpret_cast<Any>(&target))) return {};
    return existsPed(target) && ENTITY::IS_ENTITY_A_PED(target) ? target : Ped{};
}

inline void clearEnemySlot(EnemySlot& e, Ped local) {
    if (e.created && e.actor != local && existsPed(e.actor) && !PED::IS_PED_A_PLAYER(e.actor))
        PED::DELETE_PED(reinterpret_cast<Any>(&e.actor));
    e = {};
}

inline void clearEnemy(Encounter& e, Ped local) {
    for (auto& slot : e.members) if (slot.actor.valid() || slot.frame.key) clearEnemySlot(slot,local);
    e.lastSequence=0;
}
inline bool ordinaryEnemy(Ped ped, Ped local) {
    return ped != local && existsPed(ped) && ENTITY::IS_ENTITY_A_PED(ped) &&
           !PED::IS_PED_A_PLAYER(ped) && !ENTITY::IS_ENTITY_A_MISSION_ENTITY(ped) &&
           PED::IS_PED_HUMAN(ped);
}

template<class Lookup> inline void observeEnemy(Encounter& e, Ped local, Ped target,
        uint32_t session, uint64_t now, const Lookup& author) {
    // Retain independently assigned identities while a host acquires another opponent.
    for (auto& slot : e.members) {
        if (slot.actor.valid() && (!ordinaryEnemy(slot.actor,local) || author(slot.actor))) clearEnemySlot(slot,local);
    }
    if (target.valid() && !author(target) && ordinaryEnemy(target,local) && !ENTITY::IS_ENTITY_DEAD(target)) {
        auto at=std::find_if(e.members.begin(),e.members.end(),[&](const EnemySlot& slot){return slot.actor==target;});
        if (at==e.members.end())
            at=std::find_if(e.members.begin(),e.members.end(),[](const EnemySlot& slot){return !slot.actor.valid();});
        if (at!=e.members.end()) {
            if (!at->actor.valid()) {
                at->actor=target;
                e.generation = e.generation % 0x1ffffffeu + 1;
                auto index=static_cast<uint32_t>(at-e.members.begin());
                at->frame.key=(uint64_t(session)<<32) | (e.generation*uint32_t(encounterSlots)+index+1);
            }
            at->lastEngaged=now;
        }
    }
    for (auto& slot : e.members) {
        if (!slot.actor.valid()) continue;
        const auto pos = ENTITY::GET_ENTITY_COORDS(slot.actor,FALSE);
        const auto here = ENTITY::GET_ENTITY_COORDS(local,FALSE);
        const auto dx=pos.x-here.x, dy=pos.y-here.y, dz=pos.z-here.z;
        const bool isDead=ENTITY::IS_ENTITY_DEAD(slot.actor)!=FALSE;
        if (!isDead && PED::IS_PED_IN_COMBAT(slot.actor,local)) slot.lastEngaged=now;
        if (isDead && !slot.deadSince) slot.deadSince=now;
        if (dx*dx+dy*dy+dz*dz>200.f*200.f || now-slot.lastEngaged>30000 ||
            (slot.deadSince && now-slot.deadSince>4000)) { clearEnemySlot(slot,local); continue; }
        slot.frame.model=vh::invoke<uint64_t>(0x6DEF2C9A2589560Cull,slot.actor);
        slot.frame.x=pos.x; slot.frame.y=pos.y; slot.frame.z=pos.z;
        slot.frame.heading=ENTITY::GET_ENTITY_HEADING(slot.actor);
        slot.frame.health=combatHealth(slot.actor); slot.frame.weapon=combatWeapon(slot.actor);
        slot.frame.flags=sampled | (isDead ? dead : 0);
        if (!enemyValid(slot.frame,true,session)) clearEnemySlot(slot,local);
    }
}

inline bool normalizeDirection(Vector3& vector) {
    float length = std::sqrt(vector.x*vector.x + vector.y*vector.y + vector.z*vector.z);
    if (!std::isfinite(length) || length < .001f) return false;
    vector.x /= length; vector.y /= length; vector.z /= length; return true;
}

template<class Lookup> inline void combatSample(CombatCapture& capture, Ped local, Encounter& enemy,
        bool host, uint32_t session, uint64_t now, const Lookup& author) {
    auto& frame = capture.frame;
    if (now >= capture.freshUntil) frame.flags &= ~freshShot;
    const bool read = now >= capture.nextRead;
    const bool shooting = PED::IS_PED_SHOOTING(local) && now >= capture.nextShot;
    if (!read && !shooting) return;
    const Ped target = currentAim();
    if (host && read) observeEnemy(enemy,local,target,session,now,author);
    capture.nextRead = now + 100;
    frame.flags = sampled | (frame.flags & (npcTarget | freshShot));
    if (ENTITY::IS_ENTITY_DEAD(local)) frame.flags |= dead;
    if (target.valid() || PLAYER::IS_PLAYER_FREE_AIMING(PLAYER::GET_PLAYER_INDEX())) frame.flags |= aiming;
    frame.health = combatHealth(local);
    frame.weapon = combatWeapon(local);
    if (!shooting || (frame.flags & dead) || !frame.weapon) return;
    auto direction = ENTITY::GET_ENTITY_FORWARD_VECTOR(local);
    if (target.valid()) {
        const auto from = ENTITY::GET_ENTITY_COORDS(local,FALSE);
        const auto to = ENTITY::GET_ENTITY_COORDS(target,FALSE);
        direction = {to.x-from.x, to.y-from.y, to.z-from.z};
    }
    if (!normalizeDirection(direction)) return;
    const auto* intoEncounter=enemyByActor(enemy,target);
    frame.targetAuthor = intoEncounter ? intoEncounter->frame.key : target.valid() ? author(target) : 0;
    frame.flags &= ~npcTarget;
    frame.flags |= freshShot | (intoEncounter ? npcTarget : 0);
    frame.aimX = direction.x; frame.aimY = direction.y; frame.aimZ = direction.z;
    frame.shotWeapon = frame.weapon;
    if (!++capture.sequence) ++capture.sequence;
    frame.shot=capture.sequence;
    capture.nextShot = now + 150;
    capture.freshUntil = now + 350;
}

inline bool ownedReplica(Ped actor, Ped local) {
    return actor != local && existsPed(actor) && !PED::IS_PED_A_PLAYER(actor);
}

// This is called only for a verified room member's mod-created host proxy.
// Observe a fresh drop *before* reconciling that proxy to the member's health.
inline void confirmNpcHit(HostDamageEvents& log, CombatReplica& view, const Encounter& e,
        Ped actor, Ped local, uint64_t member, uint64_t now) {
    const auto hp=combatHealth(actor);
    if (!view.sampledHealth || hp>=view.previousHealth) {
        // An earlier armor-only hit must not be attributed to a later fall.
        ENTITY::CLEAR_ENTITY_LAST_DAMAGE_ENTITY(actor);
        return;
    }
    const EnemySlot* source=nullptr;
    for (const auto& slot : e.members) {
        if (slot.created || !slot.frame.key || !ordinaryEnemy(slot.actor,local)) continue;
        if (!ENTITY::HAS_ENTITY_BEEN_DAMAGED_BY_ENTITY(actor,slot.actor,FALSE,FALSE)) continue;
        if (source) { source=nullptr; break; } // Ambiguous source cannot confirm an individual strike.
        source=&slot;
    }
    ENTITY::CLEAR_ENTITY_LAST_DAMAGE_ENTITY(actor);
    if (!source || !source->frame.weapon || !member) return;
    auto& cooldown=log.sourceCooldown[(source->frame.key-1)%encounterSlots];
    if (now<cooldown) return;
    cooldown=now+250;
    if (!++log.issued) ++log.issued;
    log.queued[log.write]={{source->frame.key,member,log.issued,source->frame.weapon},now+returnHitLease};
    log.write=(log.write+1)%log.queued.size();
}

inline void syncHostHits(HostDamageEvents& log, const HostHitFrame (&hits)[8],
        uint32_t session, uint32_t packet, const Encounter& encounter, Ped local, uint64_t member, uint64_t now) {
    if (log.session!=session) {
        clearReceivedHits(log);
        log.session=session;
        // Host repeats events while in flight. Never apply a hit from before joining.
        log.acceptAfter=now+returnHitLease;
    }
    if (log.packet==packet) return;
    log.packet=packet;
    for (const auto& hit : hits) {
        if (!hit.event || hit.victim!=member || !hitValid(hit,true,session,0)) continue;
        const uint32_t delta=hit.event-log.latest;
        if (!log.latest || (delta && delta<0x80000000u)) log.latest=hit.event;
        else if (uint32_t(log.latest-hit.event)>=log.consumed.size()) continue;
        auto& seen=log.consumed[hit.event%log.consumed.size()];
        if (seen==hit.event) continue;
        const auto* source=enemyByKey(encounter,hit.enemy);
        // Source may still be awaiting its first round-robin appearance.
        if (now>=log.acceptAfter && (!source || !source->created || !ownedReplica(source->actor,local))) continue;
        seen=hit.event;
        if (now<log.acceptAfter || !existsPed(local) || ENTITY::IS_ENTITY_DEAD(local) ||
            !WEAPON::IS_WEAPON_VALID(hit.weapon)) continue;
        const auto from=ENTITY::GET_ENTITY_COORDS(source->actor,FALSE);
        const auto to=ENTITY::GET_ENTITY_COORDS(local,FALSE);
        const auto x=to.x-from.x,y=to.y-from.y,z=to.z-from.z;
        if (!(x*x+y*y+z*z<=180.f*180.f) ||
            !ENTITY::HAS_ENTITY_CLEAR_LOS_TO_ENTITY(source->actor,local,TRUE,FALSE)) continue;
        PED::APPLY_DAMAGE_TO_PED(local,15,0,source->actor,FALSE,hit.weapon);
    }
}

inline void presentPedStats(CombatReplica& view, Ped actor, Ped local,
        uint32_t health, bool isDead, uint32_t weapon, uint64_t now) {
    if (now < view.nextStats || !ownedReplica(actor,local)) return;
    view.nextStats = now + 100;
    if (!isDead && ENTITY::IS_ENTITY_DEAD(actor)) PED::RESURRECT_PED(actor);
    const int wanted = isDead ? 0 : static_cast<int>(std::max(1u,health));
    if (static_cast<int>(combatHealth(actor)) != wanted)
        ENTITY::SET_ENTITY_HEALTH(actor,wanted,{},FALSE,FALSE);
    if (!weapon && view.equipped) {
        WEAPON::SET_PED_CURRENT_WEAPON_VISIBLE(actor,FALSE,FALSE,FALSE);
        view.equipped=0;
    }
    if (!isDead && weapon && weapon != view.equipped && now >= view.nextEquip &&
        WEAPON::IS_WEAPON_VALID(weapon)) {
        view.nextEquip = now + 1000;
        if (!WEAPON::HAS_PED_GOT_WEAPON(actor,weapon,0,FALSE) && !giveWeapon(actor,weapon)) return;
        if (!ownedReplica(actor,local)) return; // giveWeapon can yield game frames.
        WEAPON::SET_CURRENT_PED_WEAPON(actor,weapon,TRUE,0,FALSE,FALSE,0);
        WEAPON::SET_PED_CURRENT_WEAPON_VISIBLE(actor,TRUE,FALSE,FALSE);
        view.equipped = weapon;
    }
}

inline void presentEnemy(EnemySlot& e, Ped local, uint64_t now, bool& maySpawn) {
    const auto& f=e.frame;
    if (!e.actor.valid()) {
        if (!maySpawn || now < e.nextSpawn) return;
        e.nextSpawn=now+1000;
        if (!vh::invoke<BOOL>(0x292E82253C0F6216ull,f.model)) return;
        maySpawn=false;
        Ped actor{};
        if (!spawnPed(f.model,{f.x,f.y,f.z},f.heading,&actor) || !ownedReplica(actor,local)) return;
        e.actor=actor; e.created=true;
        PED::SET_BLOCKING_OF_NON_TEMPORARY_EVENTS(actor,TRUE);
        ENTITY::FREEZE_ENTITY_POSITION(actor,TRUE);
    }
    ENTITY::SET_ENTITY_COORDS_NO_OFFSET(e.actor,{f.x,f.y,f.z},FALSE,FALSE,TRUE,0.f);
    ENTITY::SET_ENTITY_HEADING(e.actor,f.heading);
    presentPedStats(e.presentation,e.actor,local,f.health,(f.flags & dead)!=0,f.weapon,now);
}

inline void syncEnemy(Encounter& e, const HostEnemyFrame& f, Ped local, uint64_t now,
        bool& maySpawn, uint32_t sequence) {
    if (!f.key) { clearEnemy(e,local); return; }
    if (sequence!=e.lastSequence) {
        auto& slot=e.members[(f.key-1) % encounterSlots];
        if (slot.frame.key!=f.key || slot.frame.model!=f.model) clearEnemySlot(slot,local);
        slot.frame=f; slot.received=now;
        e.lastSequence=sequence;
    }
    for (size_t i=0; i<e.members.size(); ++i) {
        auto& slot=e.members[(i+e.spawnCursor)%e.members.size()];
        if (!slot.frame.key) continue;
        if (now-slot.received>enemyLease) { clearEnemySlot(slot,local); continue; }
        if (slot.actor.valid() && !ownedReplica(slot.actor,local)) {
            slot.actor={}; slot.created=false; slot.presentation={};
        }
        presentEnemy(slot,local,now,maySpawn);
    }
    e.spawnCursor=(e.spawnCursor+1)%e.members.size();
}

inline void drawShot(const CombatReplica& view, uint64_t now) {
    if (now >= view.flashUntil) return;
    for (float distance : {2.f, 5.f, 9.f, 14.f, 20.f}) {
        Vector3 pos{view.tracerFrom.x + distance*view.tracerDirection.x,
                    view.tracerFrom.y + distance*view.tracerDirection.y,
                    view.tracerFrom.z + distance*view.tracerDirection.z + .6f};
        alignas(8) float x[2]{}, y[2]{};
        if (GRAPHICS::GET_SCREEN_COORD_FROM_WORLD_COORD(pos,reinterpret_cast<Any>(x),reinterpret_cast<Any>(y)) &&
            x[0] >= 0 && x[0] <= 1 && y[0] >= 0 && y[0] <= 1)
            drawRect(x[0],y[0],.002f,.003f,0xFFD479E0);
    }
}

inline void combatApply(CombatReplica& view, const CombatFrame& frame, Ped actor, Ped local,
        uint64_t ownId, const Encounter& enemy, bool host, uint64_t now,
        HostDamageEvents* hitLog=nullptr, uint64_t member=0) {
    if (!(frame.flags & sampled) || !ownedReplica(actor,local)) return;
    if (view.bound != actor) {
        view = {}; view.bound = actor;
    }
    // Consume the current event when joining or rebinding. Only later events execute.
    bool advanced = view.haveBaseline && frame.shot && frame.shot != view.lastShot &&
                    uint32_t(frame.shot - view.lastShot) < 0x80000000u;
    view.haveBaseline = true;
    if (!view.lastShot || advanced) view.lastShot = frame.shot;
    const bool watchHits=host && hitLog && !(frame.flags & dead) &&
        std::any_of(enemy.members.begin(),enemy.members.end(),[](const EnemySlot& s){return s.frame.key && !s.created;});
    if (watchHits) confirmNpcHit(*hitLog,view,enemy,actor,local,member,now);
    presentPedStats(view,actor,local,frame.health,(frame.flags & dead)!=0,frame.weapon,now);
    view.sampledHealth=watchHits && ownedReplica(actor,local);
    if (view.sampledHealth) view.previousHealth=combatHealth(actor);
    if (advanced && (frame.flags & freshShot) && !(frame.flags & dead) && ownedReplica(actor,local) &&
        WEAPON::IS_WEAPON_VALID(frame.shotWeapon)) {
        auto from = ENTITY::GET_ENTITY_COORDS(actor,FALSE);
        view.tracerFrom=from; view.tracerDirection={frame.aimX,frame.aimY,frame.aimZ};
        view.flashUntil=now+85;
        Ped victim{};
        if (frame.flags & npcTarget) {
            if (const auto* slot=enemyByKey(enemy,frame.targetAuthor);
                host && slot && !slot->created && ordinaryEnemy(slot->actor,local))
                victim=slot->actor;
        } else if (ownId && frame.targetAuthor == ownId) victim = local;
        if (now >= view.nextDamage && existsPed(victim) && !ENTITY::IS_ENTITY_DEAD(victim)) {
            const auto to = ENTITY::GET_ENTITY_COORDS(victim,FALSE);
            if (hitRay(to.x-from.x,to.y-from.y,to.z-from.z,frame) &&
                ENTITY::HAS_ENTITY_CLEAR_LOS_TO_ENTITY(actor,victim,TRUE,FALSE)) {
                view.nextDamage = now + 150;
                PED::APPLY_DAMAGE_TO_PED(victim,15,0,actor,FALSE,frame.shotWeapon);
            }
        }
    }
    drawShot(view,now);
}

}
