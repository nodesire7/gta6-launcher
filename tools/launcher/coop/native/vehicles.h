#pragma once
#include "session.h"
#include "natives.h"
#include <algorithm>
#include <array>

namespace gbt {
struct VehiclePeerView {
    uint64_t author = 0;
    uint32_t session = 0;
    VehicleFrame frame{};
};

// All methods run on cooperative ViceHook fibers on the game script thread. A world owns only the vehicles
// spawned here, never ordinary world vehicles, mission cars or player peds.
class VehicleWorld {
    struct Key {
        uint64_t owner = 0;
        uint32_t session = 0, instance = 0;
        bool operator==(const Key& b) const { return owner == b.owner && session == b.session && instance == b.instance; }
    };
    struct Car {
        Key key{};
        Vehicle entity{};
        uint64_t model = 0, retry = 0;
        uint64_t request = 0;
        Vector3 spawnAt{};
        bool loading = false;
        bool live = false, retained = false, transformed = false;
        Vector3 from{}, target{};
        uint64_t blendStart = 0;
        bool hasSample = false;
        std::array<uint64_t, maxPassengerSeats> claims{};
    };
    struct SeatedCopy { Ped actor{}; Key key{}; Vehicle car{}; int seat = -2; uint64_t author = 0; };
    std::array<Car, 16> cars{};
    std::array<SeatedCopy, 15> seatedCopies{};
    Car personal{};
    std::array<Car,maxPassengerSeats> parkedPersonal{};
    uint32_t generation = 0;
    uint64_t nextBoard = 0;
    uint64_t nextRequest = 0;
    size_t nextLoad = 0;

    static Key driverKey(uint64_t author, const VehicleFrame& v) { return {author,v.ownerSession,v.instance}; }
    static Key passengerKey(const VehicleFrame& v) { return {v.owner,v.ownerSession,v.instance}; }
    static Vehicle riding(Ped p) {
        return p.valid() ? PED::GET_VEHICLE_PED_IS_USING(p,FALSE) : Vehicle{};
    }
    static bool isVehicle(Vehicle v) {
        return v.valid() && ENTITY::DOES_ENTITY_EXIST(v) && ENTITY::IS_ENTITY_A_VEHICLE(v);
    }
    static uint64_t fullModel(Vehicle v) {
        // GET_ENTITY_MODEL is a full 64-bit model key in the game VM.
        return vh::invoke<uint64_t>(0x6DEF2C9A2589560Cull,v);
    }
    static int seats(Vehicle v) {
        return std::clamp(VEHICLE::GET_VEHICLE_MAX_NUMBER_OF_PASSENGERS(v),0,maxPassengerSeats);
    }
    Car* byKey(const Key& key) {
        if (!key.owner) return nullptr;
        if (personal.key == key) return &personal;
        for (auto& parked : parkedPersonal) if (parked.key == key) return &parked;
        for (auto& car : cars) if (car.key == key) return &car;
        return nullptr;
    }
    Car* replica(Vehicle entity) {
        if (!entity.valid()) return nullptr;
        for (auto& car : cars) if (car.entity == entity) return &car;
        return nullptr;
    }
    static bool hasRiders(const Car& c) {
        return std::any_of(c.claims.begin(),c.claims.end(),[](uint64_t id){ return id != 0; });
    }
    void beginDriving(Vehicle current, uint64_t model, uint64_t author, uint32_t session) {
        if (personal.entity == current && personal.model == model && personal.key.session == session) return;
        Car next{};
        for (auto& parked : parkedPersonal) {
            if (parked.entity == current && parked.model == model && parked.key.session == session) {
                next = parked; parked = {}; break;
            }
        }
        // Someone may remain in the car they boarded after its owner switches vehicles.
        // These are borrowed references; never delete or take control of either personal car.
        if (hasRiders(personal) && personal.entity != current && isVehicle(personal.entity)) {
            auto slot = std::find_if(parkedPersonal.begin(),parkedPersonal.end(),[](const Car& car){return !car.key.owner;});
            if (slot != parkedPersonal.end()) *slot = personal;
        }
        if (!next.key.owner) {
            if (++generation == 0) ++generation;
            next.key = {author,session,generation};
            next.entity = current; next.model = model;
        }
        personal = next;
    }
    static int available(const Car& car, int preferred, uint64_t own) {
        const int count = seats(car.entity);
        auto free = [&](int seat) {
            return seat >= 0 && seat < count && (!car.claims[seat] || car.claims[seat] == own) &&
                VEHICLE::IS_VEHICLE_SEAT_FREE(car.entity,seat);
        };
        if (free(preferred)) return preferred;
        for (int i = 0; i < count; ++i) if (free(i)) return i;
        return -1;
    }
    static void retire(Car& car, Ped local) {
        if (isVehicle(car.entity) && fullModel(car.entity) == car.model) {
            bool playerInside = local.valid() && riding(local) == car.entity;
            if (!playerInside) {
                const int count = seats(car.entity);
                for (int i = -1; i < count && !playerInside; ++i) {
                    Ped p = VEHICLE::GET_PED_IN_VEHICLE_SEAT(car.entity,i);
                    playerInside = p.valid() && PED::IS_PED_A_PLAYER(p);
                }
            }
            if (playerInside) {
                // The driver has left the room while a real player is still
                // inside. Hand the replica to local physics without ejecting them.
                ENTITY::FREEZE_ENTITY_POSITION(car.entity,FALSE);
                ENTITY::SET_VEHICLE_AS_NO_LONGER_NEEDED(reinterpret_cast<uintptr_t>(&car.entity));
            } else {
                VEHICLE::DELETE_VEHICLE(reinterpret_cast<uintptr_t>(&car.entity));
            }
        }
        car = {};
    }
    void noteClaim(uint64_t author, const VehicleFrame& f) {
        if (f.mode != vehiclePassenger || f.seat < 0 || f.seat >= maxPassengerSeats || !author || author == f.owner) return;
        if (auto* c = byKey(passengerKey(f))) {
            // All processes use the same winner for racing claims. Only the
            // claimant's local game may move its own player to another seat.
            auto& winner = c->claims[f.seat];
            if (!winner || author < winner) winner = author;
        }
    }
    static float distanceSquared(Vector3 a, Vector3 b) {
        const float x = a.x-b.x, y = a.y-b.y, z = a.z-b.z;
        return x*x+y*y+z*z;
    }
    static Vector3 blended(const Car& c, uint64_t now) {
        const float t = std::min(1.f,static_cast<float>(now-c.blendStart)/snapshotMs);
        return {c.from.x+(c.target.x-c.from.x)*t, c.from.y+(c.target.y-c.from.y)*t,
                c.from.z+(c.target.z-c.from.z)*t};
    }
    void applyDriver(Car& car, const VehicleFrame& v, uint64_t now, bool& maySpawn) {
        if (car.model && car.model != v.model) return; // A model change requires a fresh instance.
        car.model = v.model;
        if (!isVehicle(car.entity) || fullModel(car.entity) != car.model) {
            car.entity = {};
            car.spawnAt={v.x,v.y,v.z};
            if (car.request || !maySpawn || now < car.retry) return;
            car.retry=now+1000;
            // Like GET_ENTITY_MODEL, the generated SDK Hash wrapper narrows this value.
            if (!vh::invoke<BOOL>(0xD21824F5CAB09D98ull,v.model)) return;
            if (!++nextRequest) ++nextRequest;
            car.request=nextRequest;
            maySpawn=false;
            return;
        }
        const Vector3 target{v.x,v.y,v.z};
        if (!car.hasSample || distanceSquared(car.target,target) != 0.f) {
            const Vector3 previous = car.hasSample ? blended(car,now) : target;
            // A teleport or newly created replica must not drive through the intervening world.
            car.from = distanceSquared(previous,target) > 64.f*64.f ? target : previous;
            car.target = target; car.blendStart = now; car.hasSample = true;
        }
        // ViceHook specifies radians for heading, but does not specify the
        // Euler rotation unit. Pass orientation through unchanged in native order 2.
        ENTITY::SET_ENTITY_ROTATION(car.entity,{v.rotX,v.rotY,v.rotZ},2,TRUE);
        const auto pose = blended(car,now);
        ENTITY::SET_ENTITY_COORDS_NO_OFFSET(car.entity,pose,FALSE,FALSE,TRUE,0.0f);
        const auto actual = ENTITY::GET_ENTITY_COORDS(car.entity,FALSE);
        // On a new segment, the old endpoint alone cannot confirm the new sample.
        car.transformed = distanceSquared(pose,actual) <= .01f &&
            (distanceSquared(car.from,car.target)==0.f || now>car.blendStart);

    }
public:
    // spawnVehicle can yield for hundreds of frames. Only worker fibers call it.
    // A slot can be recycled while the SDK waits, even for the same player/model.
    void loadNext() {
        for (size_t i=0; i<cars.size(); ++i) {
            Car& car=cars[nextLoad];
            nextLoad=(nextLoad+1)%cars.size();
            if (!car.live || !car.request || car.loading) continue;
            const auto key=car.key;
            const auto request=car.request, model=car.model;
            car.loading=true;
            Vehicle fresh{};
            const bool loaded=spawnVehicle(model,car.spawnAt,0.f,&fresh) &&
                              isVehicle(fresh) && fullModel(fresh)==model;
            if (car.request==request && car.key==key) {
                car.request=0;
                car.loading=false;
                if (loaded && car.live) {
                    car.entity=fresh;
                    car.hasSample=false;
                    ENTITY::FREEZE_ENTITY_POSITION(fresh,TRUE);
                    return;
                }
                car.retry=GetTickCount64()+15000;
            }
            if (loaded) {
                Car obsolete{};
                obsolete.entity=fresh;
                obsolete.model=model;
                retire(obsolete,PLAYER::PLAYER_PED_ID());
            }
            return;
        }
    }
    VehicleFrame capture(Ped local, uint64_t ownAuthor, uint32_t localSession) {
        VehicleFrame f{};
        const auto current = riding(local);
        if (!ownAuthor || !localSession || !isVehicle(current)) return f;
        const int seat = PED::GET_SEAT_PED_IS_USING(local);
        if (seat < -1 || seat >= seats(current) || VEHICLE::GET_PED_IN_VEHICLE_SEAT(current,seat) != local) return f;
        if (auto* foreign = replica(current)) {
            if (seat < 0) return f;
            f.mode = vehiclePassenger; f.owner = foreign->key.owner;
            f.ownerSession = foreign->key.session; f.instance = foreign->key.instance;
            f.seat = static_cast<int8_t>(seat);
        } else if (seat == -1) {
            const auto model = fullModel(current);
            if (!model) return f;
            beginDriving(current,model,ownAuthor,localSession);
            const Vector3 p = ENTITY::GET_ENTITY_COORDS(current,FALSE);
            const Vector3 rot = ENTITY::GET_ENTITY_ROTATION(current,2);
            f.mode = vehicleDriver; f.seat = -1; f.model = model; f.instance = personal.key.instance;
            f.ownerSession = localSession;
            f.x = p.x; f.y = p.y; f.z = p.z;
            f.rotX = rot.x; f.rotY = rot.y; f.rotZ = rot.z;
        }
        return validVehicle(f,localSession,true) ? f : VehicleFrame{};
    }
    void update(Ped local, uint64_t ownAuthor, uint32_t localSession, const VehicleFrame& localFrame,
                const VehiclePeerView* views, size_t count, uint64_t now, bool& maySpawn) {
        for (auto& c : cars) { c.live = false; c.retained = false; c.transformed = false; c.claims.fill(0); }
        personal.claims.fill(0);
        for (auto& parked : parkedPersonal) parked.claims.fill(0);
        for (size_t i = 0; i < count; ++i) {
            const auto& p = views[i];
            if (!p.author || p.frame.mode != vehicleDriver || !validVehicle(p.frame,p.session,true)) continue;
            const Key key = driverKey(p.author,p.frame);
            Car* c = byKey(key);
            if (!c) {
                auto slot = std::find_if(cars.begin(),cars.end(),[](const Car& car){ return !car.key.owner; });
                if (slot == cars.end()) continue;
                c = &*slot; c->key = key;
            }
            c->live = true;
            if (local.valid()) applyDriver(*c,p.frame,now,maySpawn);
        }
        for (size_t i = 0; i < count; ++i) {
            if (validVehicle(views[i].frame,views[i].session,true)) noteClaim(views[i].author,views[i].frame);
        }
        if (validVehicle(localFrame, localSession, true)) noteClaim(ownAuthor,localFrame);
        for (auto& car : parkedPersonal) {
            if (car.key.owner && (!hasRiders(car) || !isVehicle(car.entity) || fullModel(car.entity) != car.model)) car = {};
        }
        // Keep a parked vehicle only while its driver remains in the same game session and someone rides it.
        for (auto& c : cars) {
            if (!c.key.owner || c.live) continue;
            bool ownerPresent = false;
            for (size_t i = 0; i < count; ++i)
                if (views[i].author == c.key.owner && views[i].session == c.key.session) ownerPresent = true;
            c.retained = ownerPresent && hasRiders(c);
            if (!c.retained) retire(c,local);
        }
        if (!local.valid() || !ownAuthor || now < nextBoard) return;
        const Vehicle current = riding(local);
        const Vehicle target = current.valid() ? current : PED::GET_VEHICLE_PED_IS_ENTERING(local,FALSE);
        Car* c = replica(target);
        if (!c || !isVehicle(c->entity)) return;
        const int preferred = current.valid() ? PED::GET_SEAT_PED_IS_USING(local) : PED::GET_SEAT_PED_IS_TRYING_TO_ENTER(local);
        if (current.valid() && preferred >= 0 && preferred < maxPassengerSeats &&
            (!c->claims[preferred] || c->claims[preferred] == ownAuthor)) return;
        // Board only in response to the player's normal enter action, or to resolve a contested seat.
        const int alternate = available(*c,preferred,ownAuthor);
        if (alternate >= 0) PED::SET_PED_INTO_VEHICLE(local,c->entity,alternate);
        else if (current.valid()) PED::_WARP_PED_OUT_OF_VEHICLE(local);
        nextBoard = now + 200;
    }
    void detachRemote(Ped actor, Ped local) {
        if (!actor.valid() || actor == local) return;
        for (auto& copy : seatedCopies) {
            if (copy.actor != actor) continue;
            if (ENTITY::DOES_ENTITY_EXIST(actor) && !PED::IS_PED_A_PLAYER(actor) && riding(actor) == copy.car &&
                isVehicle(copy.car) && copy.seat < seats(copy.car) && VEHICLE::GET_PED_IN_VEHICLE_SEAT(copy.car,copy.seat) == actor) {
                PED::_WARP_PED_OUT_OF_VEHICLE(actor);
            }
            copy = {};
        }
    }
    bool seatRemote(Ped actor, Ped local, uint64_t author, uint32_t session, const VehicleFrame& f, bool& applied) {
        applied = false;
        if (!actor.valid() || actor == local || !author || !validVehicle(f,session,true) ||
            !f.mode || !ENTITY::DOES_ENTITY_EXIST(actor) || PED::IS_PED_A_PLAYER(actor)) return false;
        const Key key = f.mode == vehicleDriver ? driverKey(author,f) : passengerKey(f);
        Car* car = byKey(key);
        if (!car || !isVehicle(car->entity) || fullModel(car->entity) != car->model || (f.mode == vehicleDriver && !car->live) ||
            (f.mode == vehiclePassenger && (car->claims[f.seat] != author || f.seat >= seats(car->entity)))) {
            detachRemote(actor,local); return false;
        }
        auto copy = std::find_if(seatedCopies.begin(),seatedCopies.end(),[&](const SeatedCopy& s){return s.actor == actor;});
        if (copy != seatedCopies.end() && (!(copy->key == key) || copy->seat != f.seat))
            detachRemote(actor,local);
        const Ped occupant = VEHICLE::GET_PED_IN_VEHICLE_SEAT(car->entity,f.seat);
        if (occupant != actor) {
            if (occupant.valid() || !VEHICLE::IS_VEHICLE_SEAT_FREE(car->entity,f.seat)) return false;
            ENTITY::FREEZE_ENTITY_POSITION(actor,FALSE);
            PED::SET_PED_INTO_VEHICLE(actor,car->entity,f.seat);
        }
        if (riding(actor) != car->entity || VEHICLE::GET_PED_IN_VEHICLE_SEAT(car->entity,f.seat) != actor) return false;
        if (copy == seatedCopies.end()) {
            copy = std::find_if(seatedCopies.begin(),seatedCopies.end(),[](const SeatedCopy& s){return !s.actor.valid();});
            // The caller may remove a ped before obtaining a replacement handle.
            if (copy == seatedCopies.end())
                copy = std::find_if(seatedCopies.begin(),seatedCopies.end(),[&](const SeatedCopy& s){
                    return s.author == author || !ENTITY::DOES_ENTITY_EXIST(s.actor);
                });
        }
        if (copy != seatedCopies.end()) *copy = {actor,key,car->entity,f.seat,author};
        // A driver keeps the seat through a new blend segment even before the
        // first intermediate transform has been applied and may be acknowledged.
        applied = f.mode == vehiclePassenger || car->transformed;
        return true;
    }
};
}
