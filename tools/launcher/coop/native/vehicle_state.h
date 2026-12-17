#pragma once
#include <cmath>
#include <cstddef>
#include <cstdint>

namespace gbt {
// Portable wire state. Entity handles and pointers never leave the game process.
// A driver's Steam author is authenticated by the launcher; passengers only
// refer to a driver and never provide a transform for that driver's vehicle.
struct VehicleFrame {
    uint64_t owner = 0, model = 0;
    uint32_t ownerSession = 0, instance = 0;
    float x = 0, y = 0, z = 0, rotX = 0, rotY = 0, rotZ = 0;
    uint8_t mode = 0;
    int8_t seat = 0;
    uint8_t reserved[6]{};
};
static_assert(sizeof(VehicleFrame) == 56 && offsetof(VehicleFrame, mode) == 48);
constexpr uint8_t vehicleDriver = 1, vehiclePassenger = 2;
constexpr int maxPassengerSeats = 15;
inline bool validVehicle(const VehicleFrame& v, uint32_t session, bool ready) {
    for (auto b : v.reserved) if (b) return false;
    const bool zeroTransform = !v.x && !v.y && !v.z && !v.rotX && !v.rotY && !v.rotZ;
    if (!v.mode)
        return !v.owner && !v.model && !v.ownerSession && !v.instance && !v.seat && zeroTransform;
    if (!ready || !v.ownerSession || !v.instance) return false;
    if (v.mode == vehiclePassenger)
        return v.owner && !v.model && v.seat >= 0 && v.seat < maxPassengerSeats && zeroTransform;
    return v.mode == vehicleDriver && !v.owner && v.model && v.ownerSession == session && v.seat == -1 &&
        std::fabs(v.x) <= 100000 && std::fabs(v.y) <= 100000 && std::fabs(v.z) <= 100000 &&
        std::fabs(v.rotX) <= 360 && std::fabs(v.rotY) <= 360 && std::fabs(v.rotZ) <= 360;
}
}
