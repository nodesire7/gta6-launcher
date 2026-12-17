#pragma once
// Test-only game objects. These stand in for the ViceHook vehicle natives while
// the production ASI and Steam transport exercise normal control paths.
namespace {
struct GameCar {
    Vehicle handle{};
    int driver = 0, capacity = 0;
    Vector3 pos{}, rotation{};
    std::array<Ped,16> occupants{};
    bool engineOwns = false, frozen = false;
};
std::array<GameCar,18> fixtureCars{};
uint64_t nextCar = 100000;
constexpr uint64_t carModel = 0xFFEEDDCC44332211ull;
Vehicle fixtureEntering{};
int fixturePreferred = -1;
GameCar* fixtureCar(Vehicle handle) {
    if (!handle.valid()) return nullptr;
    for (auto& c : fixtureCars) if (c.handle == handle) return &c;
    return nullptr;
}
GameCar* carByDriver(int owner) {
    for (auto& c : fixtureCars) if (c.handle.valid() && c.driver == owner) return &c;
    return nullptr;
}
GameCar* createCar(int owner, Vector3 pos) {
    for (auto& c : fixtureCars) if (!c.handle.valid()) {
        c = {}; c.handle = {nextCar++,4321}; c.driver = owner; c.capacity = 15; c.pos = pos; return &c;
    }
    return nullptr;
}
GameCar* carForPed(Ped ped, int* seat = nullptr) {
    if (!ped.valid()) return nullptr;
    for (auto& c : fixtureCars) if (c.handle.valid())
        for (int i = 0; i <= c.capacity; ++i)
            if (c.occupants[i] == ped) { if (seat) *seat = i-1; return &c; }
    return nullptr;
}
void exitCar(Ped ped) {
    int seat = -2;
    if (auto c = carForPed(ped,&seat)) c->occupants[seat+1] = {};
    if (ped == local) fixtureEntering = {};
}
void putInSeat(Ped ped, GameCar* car, int seat) {
    if (!car || seat < -1 || seat >= car->capacity || (car->occupants[seat+1].valid() && car->occupants[seat+1]!=ped)) return;
    exitCar(ped);
    car->occupants[seat+1] = ped;
}
bool vehicleFixtureCall() {
    const Entity first = entity();
    auto* c = fixtureCar(first);
    switch (native) {
    case 0xD1F0E9882BD42914ull:
        if (!c) return false;
        reply(TRUE); break;
    case 0xA03313B33C26950Bull: reply(BOOL(c != nullptr)); break;
    case 0xD21824F5CAB09D98ull: reply(BOOL(cells[0] == carModel)); break;
    case 0xE5D157829F6B52FEull: {
        auto current = carForPed(first); reply(current ? current->handle : Entity{}); break;
    }
    case 0x27C85A0306D96E51ull: reply(first == local ? fixtureEntering : Entity{}); break;
    case 0x29BE432D90B37A53ull: reply(fixturePreferred); break;
    case 0xDDD5FF1AB18934A8ull: {
        int seat = -2; carForPed(first,&seat); reply(seat); break;
    }
    case 0x355B131B1FAD3E4Eull:
    case 0x8F49AC9944BF22DDull: {
        int seat = static_cast<int>(cells[2]);
        if (!c || seat < -1 || seat >= c->capacity) { ++faults; break; }
        auto p = c->occupants[seat+1];
        if (native == 0x355B131B1FAD3E4Eull) reply(BOOL(!p.valid())); else reply(p);
        break;
    }
    case 0xEA19D1F9563AA0E3ull: reply(c ? c->capacity : 0); break;
    case 0x6DEF2C9A2589560Cull: if (!c) return false; reply(carModel); break;
    case 0x6C660BB25792A0F9ull: if (!c) return false; reply(c->pos); break;
    case 0x3CD34B701F635079ull: if (!c) { ++faults; break; } reply(c->rotation); break;
    case 0x0121BBE16337CEB2ull:
        if (!c || c->driver == player) { ++faults; break; }
        std::memcpy(&c->rotation,cells+2,sizeof(Vector3)); break;
    case 0x53E25C7ADC65CCAEull:
        if (!c) return false;
        if (c->driver == player) { ++faults; break; }
        std::memcpy(&c->pos,cells+2,sizeof(Vector3)); break;
    case 0x294E68AB82610485ull:
        if (!c) return false;
        c->frozen = cells[2] != 0; break;
    case 0x61E3F9C208A4F29Dull: {
        auto car = fixtureCar({cells[2],cells[3]});
        if (!car || (!find(first) && first != local)) { ++faults; break; }
        putInSeat(first,car,static_cast<int>(cells[4])); break;
    }
    case 0x44C88ED01F49E127ull: exitCar(first); break;
    case 0x73B58F071DF56F62ull:
    case 0xBE729DC69D64058Bull: {
        auto* handle = reinterpret_cast<Vehicle*>(cells[0]);
        auto* car = handle ? fixtureCar(*handle) : nullptr;
        if (!car || car->driver == player) { ++faults; break; }
        if (native == 0x73B58F071DF56F62ull) {
            if (carForPed(local) == car) { ++faults; break; }
            *car = {};
        } else {
            car->engineOwns = true;
        }
        *handle = {}; break;
    }
    default: return false;
    }
    return true;
}
}
static bool holdNextCar=false;
static int waitingCars=0;
VH_API void testHoldNextCar(int hold) { holdNextCar=hold!=0; }
VH_API int testWaitingCars() { return waitingCars; }
VH_API BOOL spawnVehicle(uint64_t model, Vector3 p, float, Vehicle* out) {
    if (!out || model != carModel) { ++faults; return FALSE; }
    if (holdNextCar && waitingCars==0) {
        ++waitingCars;
        while (holdNextCar) scriptWait(0);
        --waitingCars;
    }
    auto* c = createCar(coordinateOwner(p.x),p);
    if (!c) return FALSE;
    *out = c->handle; return TRUE;
}
VH_API void testVehicleDrive(int state) {
    if (!state) { exitCar(local); return; }
    auto* c = carByDriver(player);
    if (!c) c = createCar(player,{1000.f*player,21.f,10.f});
    if (c) putInSeat(local,c,-1);
}
VH_API void testVehicleBoard(int owner, int preferred) {
    if (auto* c = carByDriver(owner)) {
        fixtureEntering = c->handle;
        fixturePreferred = preferred;
    }
}
VH_API void testVehicleMove(int distance) {
    if (auto c = carByDriver(player)) {
        c->pos.x = 1000.f*player + distance;
        c->pos.z = 10.f + distance;
        c->rotation = {.015625f*distance,.03125f*distance, .0625f*distance};
    }
}
VH_API void testVehicleStats(int owner,int* out) {
    GameCar* c = carByDriver(owner);
    uint32_t seated = 0;
    bool unique = true;
    for (auto& car : fixtureCars) if (car.driver == owner && car.handle.valid() && &car != c) unique = false;
    out[0] = (c && unique) ? 1 : 0;
    if (c) {
        for (int i = 0; i <= c->capacity; ++i) {
            Ped p = c->occupants[i];
            int id = 0;
            if (p == local) id = player;
            else if (auto* actor = find(p)) id = actor->owner;
            if (id > 0) seated |= 1u << (id-1);
            out[7+i] = id;
        }
    }
    out[1] = seated;
    out[2] = c ? static_cast<int>(c->pos.x) - 1000*owner : -9999;
    out[3] = c ? static_cast<int>(c->pos.z)-10 : -9999;
    out[4] = c ? static_cast<int>(c->rotation.z*16.f) : -9999;
    out[5] = faults;
    out[6] = c && c->engineOwns;
}
