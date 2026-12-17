// Native vehicle record and placement APIs from worldsmith by worldsmithh (GPL-3.0-or-later).
use crate::gbt_roster::{Car, Key, Roster};
use crate::{game, garage, locate::Game, mem::read, scriptthread, spawn};
use std::collections::HashMap;
use std::time::{Duration, Instant};

#[derive(Clone, Copy)]
struct Live {
    handle: [u64; 2],
    ptr: u64,
    model: u32,
    record: u32,
}

#[derive(Default)]
pub(crate) struct Summons(HashMap<Key, Live>);

fn nearby(a: [f32; 3], b: [f32; 3]) -> bool {
    (a[0] - b[0]).hypot(a[1] - b[1]).hypot(a[2] - b[2]) <= 8.0
}

pub(crate) fn restore_marker(g: &Game, car: &Car, veh: u64, owner: u32) -> &'static str {
    let linked = garage::legitimize(g, veh, car.item.ptr);
    let marked = garage::attach_marker(g, owner, veh);
    match (linked, marked) {
        (true, true) => "已绑定个人载具地图标志。",
        (false, _) => "个人载具实体关联尚未确认，可再次登记以恢复标志。",
        (_, false) => "地图标志尚未绑定，可再次登记以恢复标志。",
    }
}

impl Summons {
    pub fn record_for(&self, g: &Game, veh: u64, roster: &Roster) -> Option<Key> {
        let handle = scriptthread::handle_of(g.base, veh);
        self.0.iter().find_map(|(key, v)| {
            let car = roster.car(*key, v.model)?;
            (v.ptr == veh
                && v.handle == handle
                && read::<u32>(car.item.ptr + 0x68) == Some(v.record))
            .then_some(*key)
        })
    }

    pub fn call(
        &mut self,
        g: &Game,
        ped: u64,
        car: &Car,
        roster: &Roster,
    ) -> Result<String, String> {
        let player = game::world_position(ped).ok_or("未能读取角色位置")?;
        let dir = read::<[f32; 2]>(ped + 0x50).ok_or("未能读取角色朝向")?;
        let at = [
            player[0] + dir[0] * 5.,
            player[1] + dir[1] * 5.,
            player[2] + 0.5,
        ];
        let item = car.item;
        let record = read::<u32>(item.ptr + 0x68).ok_or("未能读取车辆记录")?;
        let serial = read::<u32>(item.ptr + 0x5c).ok_or("未能读取车辆编号")?;
        let cached = self.0.get(&item.key).filter(|v| {
            v.record == record
                && v.model == item.hash
                && spawn::is_live_vehicle(g, v.ptr)
                && scriptthread::handle_of(g.base, v.ptr) == v.handle
        });
        let existing = if let Some(v) = cached {
            Some(v.ptr)
        } else if serial != 0
            && roster
                .cars
                .iter()
                .all(|c| c.item.key == item.key || read::<u32>(c.item.ptr + 0x5c) != Some(serial))
        {
            garage::cars_with_serial(g, serial, 0).into_iter().next()
        } else {
            None
        };

        // Calling a car only places a world entity. Parking, swapping inventory items,
        // attaching the phone marker and claiming ownership belong to separate actions.
        let entity = match existing {
            Some(v) => {
                let pos = game::world_position(v).ok_or("未能读取车辆位置")?;
                if !nearby(pos, player) && !spawn::teleport(g, v, at) {
                    return Err("车辆未能移到身边，请在空旷处重试".into());
                }
                v
            }
            None => {
                if record == 0 {
                    return Err("这辆车尚无可恢复的原生车辆记录".into());
                }
                garage::summon_record(g, ped, record)?
            }
        };
        let handle = scriptthread::handle_of(g.base, entity);
        if handle == [0; 2] {
            return Err("未能确认召唤车辆的实体".into());
        }
        // Native placement may complete on a later game frame. Check the selected
        // entity's actual 3D distance before reporting arrival.
        let deadline = Instant::now() + Duration::from_secs(4);
        let mut resolved = Some(entity);
        let mut correct_after = Instant::now() + Duration::from_millis(300);
        let mut corrections = 0;
        let mut near_last_frame = false;
        loop {
            if game::player_ped(g).ok() != Some(ped) {
                return Err("角色已切换，请重新选择车辆".into());
            }
            let p = game::world_position(ped).ok_or("未能读取角色位置")?;
            resolved = resolved
                .filter(|&v| {
                    spawn::is_live_vehicle(g, v) && scriptthread::handle_of(g.base, v) == handle
                })
                .or_else(|| {
                    spawn::vehicles_near(g, [at[0], at[1]], 100.0)
                        .into_iter()
                        .find(|&v| scriptthread::handle_of(g.base, v) == handle)
                });
            if let Some(v) = resolved {
                self.0.insert(
                    item.key,
                    Live {
                        ptr: v,
                        handle,
                        record,
                        model: item.hash,
                    },
                );
                let close = game::world_position(v).is_some_and(|q| nearby(p, q));
                if close && near_last_frame {
                    let status = if car.active
                        && let Some(owner) = garage::character(g)
                        && read::<u32>(car.item.ptr + 0x58) == Some(owner)
                    {
                        restore_marker(g, car, v, owner)
                    } else {
                        ""
                    };
                    return Ok(format!("{} 已在你身边。{status}", car.name));
                }
                near_last_frame = close;
                if !close && corrections < 3 && Instant::now() >= correct_after {
                    let d = read::<[f32; 2]>(ped + 0x50).ok_or("未能读取角色朝向")?;
                    spawn::teleport(g, v, [p[0] + d[0] * 5., p[1] + d[1] * 5., p[2] + 0.5]);
                    corrections += 1;
                    correct_after = Instant::now() + Duration::from_millis(400);
                }
            } else {
                near_last_frame = false;
            }
            if Instant::now() >= deadline {
                return Err("游戏已收到召唤请求，尚未确认车辆到达身边".into());
            }
            std::thread::sleep(Duration::from_millis(80));
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn arrival_checks_vertical_and_horizontal_distance() {
        assert!(nearby([0.; 3], [5., 0., 0.5]));
        assert!(!nearby([0.; 3], [0., 0., 10.]));
        assert!(!nearby([0.; 3], [6., 6., 0.]));
    }
}
