// Inventory item and garage conventions from worldsmith by worldsmithh (GPL-3.0-or-later).
use crate::garage::{self, Item};
use std::{collections::HashMap, sync::LazyLock};

pub type Key = [u8; 16];
static MODELS: LazyLock<HashMap<u32, &'static str>> = LazyLock::new(|| {
    include_str!("vehicle-names.txt")
        .lines()
        .map(str::trim)
        .map(|name| {
            (
                garage::joaat(&format!("vehiclespec_{name}_base_spec_item")),
                name,
            )
        })
        .collect()
});
static PLACES: LazyLock<HashMap<u32, &'static str>> = LazyLock::new(|| {
    include_str!("property-names.tsv")
        .lines()
        .filter_map(|line| {
            let (hash, name) = line.split_once('\t')?;
            Some((u32::from_str_radix(hash, 16).ok()?, name.trim()))
        })
        .collect()
});

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct GarageId {
    property: u32,
    index: usize,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Slot {
    Parked(GarageId, u32),
    Personal(u32),
    Record(Key),
}

pub struct Destination {
    pub key: Key,
    pub place: garage::Garage,
    pub label: String,
    pub free: Option<u32>,
}
pub struct Car {
    pub item: Item,
    pub property: Option<u32>,
    pub active: bool,
    pub parked: bool,
    pub name: String,
}
pub fn slot_title(location: &str, car: Option<&Car>) -> String {
    let occupant = car.map_or("空位", |car| car.name.as_str());
    let status = if car.is_some_and(|c| c.active) {
        "（个人载具）"
    } else {
        ""
    };
    format!("{location}：{occupant}{status}")
}

pub struct Roster {
    pub garages: Vec<Destination>,
    pub cars: Vec<Car>,
}
impl Roster {
    pub fn read(all: &[Item]) -> Self {
        let mut garages = Vec::new();
        for place in garage::garages(all) {
            let Some(item) = all.iter().find(|i| i.ptr == place.item) else {
                continue;
            };
            let label = PLACES
                .get(&place.property)
                .map(|s| s.to_string())
                .unwrap_or_else(|| format!("车库 {:08X}", place.property));
            let free = garage::shown_spots(place.spots).find(|n| {
                let slot = garage::joaat(&format!("slotid_vehicle_{n}"));
                !all.iter().any(|i| i.parent == place.item && i.slot == slot)
            });
            garages.push(Destination {
                key: item.key,
                place,
                label,
                free,
            });
        }
        garages.sort_by(|a, b| a.label.cmp(&b.label).then(a.key.cmp(&b.key)));
        let storage = all.iter().find(|i| i.hash == garage::PERSONAL_STORAGE);
        let mut cars = Vec::new();
        for item in garage::cars(all) {
            let place = garages.iter().find(|d| d.place.item == item.parent);
            let active = storage.is_some_and(|s| s.ptr == item.parent);
            let name = MODELS
                .get(&item.hash)
                .map(|s| s.to_string())
                .unwrap_or_else(|| format!("{:08X}", item.hash));
            let property = place.map(|d| d.place.property).or_else(|| {
                crate::mem::ptr_ok(item.ptr)
                    .then(|| crate::mem::read::<u32>(item.ptr + 0x70))
                    .flatten()
                    .filter(|p| *p != 0)
            });
            cars.push(Car {
                property,
                item,
                active,
                parked: place.is_some(),
                name,
            });
        }
        cars.sort_by(|a, b| a.name.cmp(&b.name).then(a.item.key.cmp(&b.item.key)));
        Self { garages, cars }
    }
    // The SDK keeps buttons until unload. Identify a location across vehicle
    // changes and save loads; resolve its current occupant from each fresh roster.
    pub fn locations(&self) -> Vec<(GarageId, &Destination, String)> {
        let mut counts = HashMap::new();
        self.garages
            .iter()
            .map(|d| {
                let index = counts.entry(d.place.property).or_insert(0);
                let id = GarageId {
                    property: d.place.property,
                    index: *index,
                };
                *index += 1;
                let label = if *index == 1 {
                    d.label.clone()
                } else {
                    format!("{} ({})", d.label, index)
                };
                (id, d, label)
            })
            .collect()
    }
    pub fn destination(&self, id: GarageId) -> Option<&Destination> {
        self.garages
            .iter()
            .filter(|d| d.place.property == id.property)
            .nth(id.index)
    }
    pub fn occupant(&self, slot: Slot) -> Option<&Car> {
        let (parent, number) = match slot {
            Slot::Parked(id, n) => (Some(self.destination(id)?.place.item), n),
            Slot::Personal(n) => (None, n),
            Slot::Record(key) => return self.cars.iter().find(|c| c.item.key == key),
        };
        let hash = garage::joaat(&format!("slotid_vehicle_{number}"));
        self.cars.iter().find(|c| {
            c.item.slot == hash
                && match parent {
                    Some(p) => c.parked && c.item.parent == p,
                    None => c.active,
                }
        })
    }
    pub fn house(&self, slot: Slot) -> Option<u32> {
        if let Slot::Parked(id, _) = slot {
            return Some(id.property);
        }
        let car = self.occupant(slot)?;
        car.property.or_else(|| {
            let first = self.garages.first()?.place.property;
            (car.active && self.garages.iter().all(|d| d.place.property == first)).then_some(first)
        })
    }
    pub fn house_label(property: Option<u32>) -> String {
        property.map_or_else(
            || "房屋归属待确认".into(),
            |p| {
                PLACES
                    .get(&p)
                    .map(|s| s.to_string())
                    .unwrap_or_else(|| format!("车库 {p:08X}"))
            },
        )
    }
    pub fn slots(&self) -> Vec<(Slot, String)> {
        let mut slots = Vec::new();
        for (id, d, _) in self.locations() {
            // Include any occupied native slot even if it is outside the default UI range.
            for n in 0..40 {
                let slot = Slot::Parked(id, n);
                if garage::shown_spots(d.place.spots).contains(&n) || self.occupant(slot).is_some()
                {
                    let label = if id.index > 0 {
                        format!("车库 {} · 车位 {}", id.index + 1, n + 1)
                    } else {
                        format!("车位 {}", n + 1)
                    };
                    slots.push((slot, label));
                }
            }
        }
        for n in 0..40 {
            let slot = Slot::Personal(n);
            if self.occupant(slot).is_some() {
                slots.push((slot, format!("车位 {}", n + 1)));
            }
        }
        // WorldSmith lists every native car record, including records outside the
        // displayed garage range. Keep their identities when building the menu.
        let listed: std::collections::HashSet<Key> = slots
            .iter()
            .filter_map(|(slot, _)| self.occupant(*slot).map(|car| car.item.key))
            .collect();
        for c in self.cars.iter().filter(|c| !listed.contains(&c.item.key)) {
            slots.push((Slot::Record(c.item.key), "车辆记录".into()));
        }
        slots
    }
    pub fn summary(&self) -> String {
        let lines: Vec<_> = self
            .slots()
            .into_iter()
            .map(|(slot, label)| {
                format!(
                    "{} · {}",
                    Self::house_label(self.house(slot)),
                    slot_title(&label, self.occupant(slot))
                )
            })
            .collect();
        if lines.is_empty() {
            return "当前存档没有已登记的车辆或车位".into();
        }
        lines.join("；")
    }
    #[cfg(test)]
    pub fn garage(&self, key: Key, property: u32) -> Option<&Destination> {
        self.garages
            .iter()
            .find(|d| d.key == key && d.place.property == property)
    }
    pub fn car(&self, key: Key, model: u32) -> Option<&Car> {
        self.cars
            .iter()
            .find(|c| c.item.key == key && c.item.hash == model)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn item(id: u8, parent: u8, hash: u32, slot: u32) -> Item {
        Item {
            ptr: id as u64,
            key: [id; 16],
            parent: parent as u64,
            hash,
            slot,
        }
    }
    #[test]
    fn refresh_lists_current_occupant_after_replace_and_delete() {
        let slot = garage::joaat("slotid_vehicle_0");
        let model = |name| garage::joaat(&format!("vehiclespec_{name}_base_spec_item"));
        let mut inventory = vec![
            item(1, 0, garage::PERSONAL_STORAGE, 0),
            item(2, 1, model("ganado"), slot),
        ];
        assert_eq!(
            Roster::read(&inventory).summary(),
            "房屋归属待确认 · 车位 1：ganado（个人载具）"
        );
        inventory[1] = item(3, 1, model("zorrusso"), slot);
        assert_eq!(
            Roster::read(&inventory).summary(),
            "房屋归属待确认 · 车位 1：zorrusso（个人载具）"
        );
        inventory.pop();
        assert_eq!(
            Roster::read(&inventory).summary(),
            "当前存档没有已登记的车辆或车位"
        );
    }
    #[test]
    fn active_only_and_existing_parked_records() {
        let slot = garage::joaat("slotid_vehicle_0");
        let mut items = vec![
            item(1, 0, garage::PERSONAL_STORAGE, 0),
            item(2, 1, 123, slot),
        ];
        let active_only = Roster::read(&items);
        assert_eq!(active_only.cars.len(), 1);
        assert!(active_only.cars[0].active);
        items.extend([
            item(3, 0, 17, 0),
            item(4, 3, 1, 0),
            item(5, 4, garage::joaat("garage_01"), 0),
        ]);
        assert_eq!(
            Roster::read(&items).garage([5; 16], 17).unwrap().free,
            Some(0)
        );
        items.push(item(6, 5, 124, slot));
        let roster = Roster::read(&items);
        assert_eq!(roster.cars.len(), 2);
        assert!(
            roster
                .cars
                .iter()
                .any(|c| c.parked && c.item.key == [6; 16])
        );
        assert!(roster.garage([5; 16], 17).unwrap().free.is_none());
        items.push(item(7, 4, garage::joaat("garage_02"), 0));
        let roster = Roster::read(&items);
        assert!(roster.car([2; 16], 124).is_none());
        assert!(roster.car([2; 16], 123).unwrap().active);
        assert_eq!(roster.garage([7; 16], 17).unwrap().free, Some(1));
        assert!(roster.garage([8; 16], 17).is_none());
    }
}
