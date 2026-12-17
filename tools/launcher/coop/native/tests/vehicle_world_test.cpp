#define NOMINMAX
#include "mock_host.cpp"
#include "../vehicles.h"
#include <cassert>
#include <cstdio>

int main() {
    using namespace gbt;
    player = 3;
    VehicleWorld world;
    VehicleFrame driver{};
    driver.mode = vehicleDriver;
    driver.model = carModel;
    driver.seat = -1;
    driver.x = 1000.f;
    driver.z = 10.f;
    driver.ownerSession = 41;
    driver.instance = 2;
    assert(validVehicle(driver,41,true));
    auto invalid = driver;
    invalid.rotZ = NAN;
    assert(!validVehicle(invalid,41,true));
    invalid = driver; invalid.owner = 5;
    assert(!validVehicle(invalid,41,true));
    VehiclePeerView views[] = {{1,41,driver},{}};
    bool spawn = true;
    auto frame = world.capture(local,3,43);
    world.update(local,3,43,frame,views,2,1000,spawn);
    world.loadNext();
    world.update(local,3,43,frame,views,2,1001,spawn);
    auto* car = carByDriver(1);
    assert(car && car->frozen);
    assert(spawnPed(modelBase,{1000.f,12.f,18.5f},0,&actors[0].handle));
    bool applied = false;
    assert(world.seatRemote(actors[0].handle,local,1,41,driver,applied) && applied);
    assert(!world.seatRemote(local,local,1,41,driver,applied) && !applied);
    testVehicleBoard(1,0);
    world.update(local,3,43,frame,views,2,1200,spawn);
    frame = world.capture(local,3,43);
    assert(frame.mode == vehiclePassenger && frame.seat == 0 && frame.owner == 1);
    VehicleFrame other = frame;
    views[1] = {2,42,other};
    world.update(local,3,43,frame,views,2,1450,spawn);
    frame = world.capture(local,3,43);
    assert(frame.mode == vehiclePassenger && frame.seat == 1);
    assert(spawnPed(modelBase,{2000.f,12.f,18.5f},0,&actors[1].handle));
    assert(world.seatRemote(actors[1].handle,local,2,42,other,applied) && applied);
    assert(car->occupants[1] == actors[1].handle && car->occupants[2] == local);
    // An ordinary two-seater cannot be expanded to fit 16 players. A player
    // attempting a full car must stay outside, without moving its occupants.
    exitCar(local);
    car->capacity = 1;
    testVehicleBoard(1,0);
    world.update(local,3,43,{},views,2,1800,spawn);
    assert(carForPed(local) == nullptr && car->occupants[1] == actors[1].handle);
    car->capacity = 3;
    world.update(local,3,43,{},views,2,2040,spawn);
    assert(car->occupants[2] == local);
    frame = world.capture(local,3,43);
    // The remote driver disappears while the local rider is still inside.
    views[0] = {};
    world.update(local,3,43,frame,views,2,2280,spawn);
    assert(car->handle.valid() && car->engineOwns && !car->frozen && car->occupants[2] == local);
    assert(world.capture(local,3,43).mode == 0);
    // The car advances between 10-Hz samples; a discontinuity snaps. Euler
    // values from the native stay intact instead of interpolating in speculative units.
    views[0] = {1,41,driver}; views[1] = {};
    views[0].frame.instance = 9;
    views[0].frame.x = 1200.f;
    spawn = true;
    world.update(local,3,43,{},views,1,3000,spawn);
    world.loadNext();
    world.update(local,3,43,{},views,1,3001,spawn);
    auto moving = std::find_if(fixtureCars.begin(),fixtureCars.end(),[](const GameCar& c){
        return c.driver==1 && c.handle.valid() && !c.engineOwns;
    });
    assert(moving!=fixtureCars.end() && moving->pos.x==1200.f);
    assert(world.seatRemote(actors[0].handle,local,1,41,views[0].frame,applied) && applied);
    views[0].frame.x = 1210.f; views[0].frame.rotZ = -3.12f;
    world.update(local,3,43,{},views,1,3100,spawn);
    assert(moving->pos.x==1200.f && moving->rotation.z==-3.12f);
    assert(world.seatRemote(actors[0].handle,local,1,41,views[0].frame,applied) && !applied);
    assert(carForPed(actors[0].handle)==&*moving);
    world.update(local,3,43,{},views,1,3150,spawn);
    assert(moving->pos.x==1205.f);
    assert(world.seatRemote(actors[0].handle,local,1,41,views[0].frame,applied) && applied);
    world.update(local,3,43,{},views,1,3200,spawn);
    assert(moving->pos.x==1210.f);
    views[0].frame.x = 1400.f;
    world.update(local,3,43,{},views,1,3250,spawn);
    assert(moving->pos.x==1400.f);
    // Local cars are borrowed. Change driver's car while a remote passenger
    // remains in the first one, then return to the same stable vehicle identity.
    exitCar(local);
    testVehicleDrive(1);
    auto first = world.capture(local,3,43);
    assert(first.mode==vehicleDriver);
    auto* personalCar = carByDriver(3);
    VehicleFrame rider{};
    rider.mode=vehiclePassenger; rider.owner=3; rider.ownerSession=43; rider.instance=first.instance; rider.seat=0;
    views[0]={2,42,rider}; views[1]={};
    world.update(local,3,43,first,views,1,4000,spawn);
    assert(world.seatRemote(actors[1].handle,local,2,42,rider,applied) && applied);
    auto* nextCar = createCar(3,{3300.f,12.f,3.f});
    putInSeat(local,nextCar,-1);
    auto second = world.capture(local,3,43);
    assert(second.mode==vehicleDriver && second.instance!=first.instance);
    world.update(local,3,43,second,views,1,4300,spawn);
    assert(world.seatRemote(actors[1].handle,local,2,42,rider,applied) && applied);
    assert(carForPed(actors[1].handle)==personalCar);
    putInSeat(local,personalCar,-1);
    assert(world.capture(local,3,43).instance==first.instance);
    // A game script moved this replica to another car. Releasing its stale
    // network seat must not eject it from an unrelated seat.
    putInSeat(actors[1].handle,nextCar,0);
    world.detachRemote(actors[1].handle,local);
    assert(carForPed(actors[1].handle)==nextCar);
    assert(faults == 0);
    std::puts("PASS actual VehicleWorld: wire guard, driver/seat readback, contested seat, disconnect preserves occupied car, full two-seater, midpoint/teleport, parked personal car, stale-seat cleanup");
}
