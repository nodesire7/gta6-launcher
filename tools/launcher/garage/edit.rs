use crate::garage::{self, Item};
use crate::gbt_roster::{Car, Key};
use crate::{game, locate::Game};
use std::time::{Duration, Instant};

#[derive(Clone, Copy, PartialEq, Eq, Hash)]
pub enum Edit {
    Delete,
    Replace,
}

#[derive(Clone, Copy, PartialEq)]
pub struct Selection {
    pub edit: Edit,
    pub ped: u64,
    pub key: Key,
    pub model: u32,
    pub parent: Key,
    pub slot: u32,
    pub source: [u64; 2],
    pub source_item: Option<(Key, u64, u32)>,
    pub owner: u32,
    pub record: u32,
}

#[derive(Default)]
pub struct Confirmation(Option<(Selection, Instant)>);
impl Confirmation {
    pub fn invalidate(&mut self, ped: u64, target: Option<(Key, u32)>) -> bool {
        let stale = self.0.is_some_and(|(s, t)| {
            s.ped != ped
                || Some((s.key, s.model)) != target
                || t.elapsed() > Duration::from_secs(30)
        });
        if stale {
            self.0 = None;
        }
        stale
    }

    pub fn press(&mut self, previous: Self, selection: Selection) -> bool {
        if previous
            .0
            .is_some_and(|(s, t)| s == selection && t.elapsed() <= Duration::from_secs(30))
        {
            return true;
        }
        self.0 = Some((selection, Instant::now()));
        false
    }
}

fn wait_inventory(g: &Game, ped: u64, mut check: impl FnMut(&[Item]) -> bool) -> bool {
    for _ in 0..30 {
        if game::player_ped(g).ok() != Some(ped) {
            return false;
        }
        let all = garage::items(g, ped);
        if !all.is_empty() && check(&all) {
            return true;
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    false
}

pub fn delete(g: &Game, ped: u64, item: Item) -> Result<(), String> {
    garage::remove_car(g, ped, item.ptr)?;
    if !wait_inventory(g, ped, |all| {
        all.iter().any(|i| i.ptr == item.parent) && all.iter().all(|i| i.key != item.key)
    }) {
        return Err("未确认车辆记录已删除，请刷新查看".into());
    }
    Ok(())
}

fn find_at(all: &[Item], key: Key, parent: u64, slot: u32) -> Option<Item> {
    all.iter()
        .copied()
        .find(|i| i.key == key && i.parent == parent && i.slot == slot)
}

// Stage the incoming world vehicle before touching an occupied spot. Keep the
// displaced record and its parts intact until the replacement is verified.
pub fn replace(
    g: &Game,
    ped: u64,
    target: &Car,
    property: u32,
    seated: u64,
    owner: u32,
    owned: Option<Item>,
) -> Result<Key, String> {
    let old = target.item;
    let inventory = || garage::items(g, ped);
    let original = inventory();
    let temp = garage::parking_slot(&original).ok_or("暂存车位已满")?;
    let incoming = if let Some(item) = owned {
        item
    } else {
        let (ptr, _) = garage::park_world_car(g, ped, seated, temp.0, property, temp.1, owner)?;
        inventory()
            .into_iter()
            .find(|i| i.ptr == ptr && i.parent == temp.0 && i.slot == temp.1)
            .ok_or("未能确认新车记录，原车仍在车位")?
    };
    let staged = owned.is_none();
    let result = (|| {
        let all = inventory();
        let backup = garage::parking_slot(&all).ok_or("暂存车位已满")?;
        if game::player_ped(g).ok() != Some(ped)
            || find_at(&all, old.key, old.parent, old.slot).is_none()
            || find_at(&all, incoming.key, incoming.parent, incoming.slot).is_none()
            || old.key == incoming.key
        {
            return Err("车位或车辆已变化，请重新选择".into());
        }
        let moved = garage::move_item(g, ped, old.ptr, backup.0, backup.1);
        if !wait_inventory(g, ped, |items| {
            find_at(items, old.key, backup.0, backup.1).is_some()
        }) {
            return Err(moved
                .err()
                .unwrap_or_else(|| "未确认原车已暂存，请刷新查看".into()));
        }
        let placed = (|| {
            let all = inventory();
            if all
                .iter()
                .any(|i| i.parent == old.parent && i.slot == old.slot)
            {
                return Err("目标车位已被占用".to_string());
            }
            let src = find_at(&all, incoming.key, incoming.parent, incoming.slot)
                .ok_or("待存车辆已变化")?;
            garage::relocate(
                g,
                ped,
                src.ptr,
                old.parent,
                old.slot,
                garage::Place {
                    out: false,
                    property,
                    owner: None,
                },
            )?;
            if !wait_inventory(g, ped, |items| {
                find_at(items, incoming.key, old.parent, old.slot).is_some()
            }) {
                return Err("未确认新车入位".into());
            }
            Ok(())
        })();
        if let Err(e) = placed {
            let all = inventory();
            if !all
                .iter()
                .any(|i| i.parent == old.parent && i.slot == old.slot)
                && let Some(saved) = find_at(&all, old.key, backup.0, backup.1)
            {
                let _ = garage::move_item(g, ped, saved.ptr, old.parent, old.slot);
                if wait_inventory(g, ped, |items| {
                    find_at(items, old.key, old.parent, old.slot).is_some()
                }) {
                    return Err(format!("覆盖失败，原车已归位：{e}"));
                }
            }
            return Err(format!("覆盖中断，原车记录保留。请刷新检查再保存：{e}"));
        }
        let saved = find_at(&inventory(), old.key, backup.0, backup.1)
            .ok_or("新车已入位，暂存记录已变化")?;
        delete(g, ped, saved).map_err(|e| format!("新车已入位，旧记录清理未确认：{e}"))
    })();
    if staged
        && result.is_err()
        && game::player_ped(g).ok() == Some(ped)
        && let Some(i) = find_at(&inventory(), incoming.key, incoming.parent, incoming.slot)
    {
        delete(g, ped, i).map_err(|e| {
            format!(
                "{}；暂存的新车清理未确认：{e}",
                result.as_ref().unwrap_err()
            )
        })?;
    }
    result.map(|_| incoming.key)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn confirmation_binds_action_and_expires_after_use() {
        let selection = Selection {
            edit: Edit::Replace,
            ped: 1,
            key: [1; 16],
            model: 2,
            parent: [3; 16],
            slot: 4,
            source: [0; 2],
            source_item: None,
            owner: 5,
            record: 6,
        };
        let mut c = Confirmation::default();
        let press = |c: &mut Confirmation, s| {
            let previous = std::mem::take(c);
            c.press(previous, s)
        };
        assert!(!press(&mut c, selection));
        let other = Selection {
            source: [1, 2],
            ..selection
        };
        assert!(!press(&mut c, other));
        assert!(press(&mut c, other));
        assert!(!press(&mut c, other));
        assert!(!press(
            &mut c,
            Selection {
                edit: Edit::Delete,
                ..other
            }
        ));
        assert!(!press(&mut c, selection));
        c.0.as_mut().unwrap().1 -= Duration::from_secs(31);
        assert!(!press(&mut c, selection));
    }
}
