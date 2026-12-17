// Native garage operations: worldsmith by worldsmithh and the worldsmith contributors (GPL-3.0-or-later).
#[path = "gbt_display.rs"]
mod display;

use crate::gbt_edit::{self, Confirmation, Edit, Selection};
use crate::gbt_roster::{Car, Key, Roster, Slot};
use crate::{game, gamethread, garage, lang, locate, scriptthread, spawn};
use menyoo_plugin_sdk::{MenuHandle, PluginContext, define_menyoo_plugin};
use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, mpsc};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

#[derive(Clone, Copy)]
enum Operation {
    Call,
    Delete,
    Replace,
    Park,
}

impl Operation {
    fn label(self) -> &'static str {
        match self {
            Self::Call => "召唤车辆",
            Self::Delete => "删除车辆",
            Self::Replace => "覆盖车位",
            Self::Park => "停入车辆",
        }
    }
}

#[derive(Clone, Copy)]
enum Action {
    Park(u64, Slot),
    Claim(u64),
    Refresh,
    Background,
    Pick(usize),
    Operate(Option<u32>, Operation),
    Call(Slot, Key),
    Select(Edit, Slot, Key),
}
struct Worker {
    tx: mpsc::SyncSender<(u64, u64, Action)>,
    board: Arc<Mutex<display::Board>>,
    toggle_key: display::ToggleKey,
    result: mpsc::Receiver<(u64, String)>,
    next_refresh: Instant,
    thread: JoinHandle<()>,
}
static MENU_SESSION: AtomicU64 = AtomicU64::new(0);
static WORKER: Mutex<Option<Worker>> = Mutex::new(None);

fn dispatch(ctx: PluginContext, action: Action) {
    if let Some(w) = WORKER.lock().unwrap().as_ref() {
        if w.tx
            .try_send((
                MENU_SESSION.load(Ordering::Acquire),
                ctx.game_base(),
                action,
            ))
            .is_err()
        {
            ctx.notify("我的车库", "", "上一个车库操作正在进行");
        }
    }
}

struct Row {
    house: Option<u32>,
    label: String,
    live: Option<Slot>,
}

struct GarageMenu {
    menu: MenuHandle,
    houses: HashMap<Option<u32>, MenuHandle>,
    rows: Vec<Row>,
    selected: Option<usize>,
    mode: Option<(Option<u32>, Operation)>,
    lines: String,
    status: String,
    summons: crate::gbt_summon::Summons,
    confirmation: Confirmation,
    ctx: PluginContext,
}
impl GarageMenu {
    fn sync(&mut self, roster: &Roster) {
        for row in &mut self.rows {
            row.live = None;
        }
        let mut extras = HashMap::new();
        self.lines.clear();
        for (slot, mut label) in roster.slots() {
            let house = roster.house(slot);
            match slot {
                Slot::Personal(n) => label = format!("车位 {}（个人载具位）", n + 1),
                Slot::Record(_) => {
                    let index = extras.entry(house).or_insert(0);
                    *index += 1;
                    label = format!("其他车辆记录 {}", index);
                }
                Slot::Parked(..) => {}
            }
            let car = roster.occupant(slot);
            if let Some((index, row)) = self
                .rows
                .iter_mut()
                .enumerate()
                .find(|(_, r)| r.house == house && r.label == label)
            {
                row.live = Some(slot);
                display::row(
                    &mut self.lines,
                    index,
                    &Roster::house_label(house),
                    &label,
                    car,
                );
                continue;
            }
            let ctx = self.ctx;
            let parent = match self.houses.entry(house) {
                std::collections::hash_map::Entry::Occupied(e) => *e.get(),
                std::collections::hash_map::Entry::Vacant(e) => {
                    let Some(parent) = self.menu.register_child_submenu(
                        &Roster::house_label(house),
                        "先选操作，再点车位；默认召唤。",
                    ) else {
                        continue;
                    };
                    for op in [
                        Operation::Call,
                        Operation::Park,
                        Operation::Delete,
                        Operation::Replace,
                    ] {
                        parent.on_action(
                            op.label(),
                            "选择本次操作，再点此房屋中的目标车位。",
                            move || dispatch(ctx, Action::Operate(house, op)),
                        );
                    }
                    *e.insert(parent)
                }
            };
            let index = self.rows.len();
            if parent.on_action(
                &label,
                "对该车位执行当前操作。删除和覆盖需在同一行按两次。",
                move || dispatch(ctx, Action::Pick(index)),
            ) != 0
            {
                display::row(
                    &mut self.lines,
                    index,
                    &Roster::house_label(house),
                    &label,
                    car,
                );
                self.rows.push(Row {
                    house,
                    label,
                    live: Some(slot),
                });
            }
        }
    }

    fn pick(&mut self, index: usize, roster: &Roster) -> Result<Action, String> {
        let row = self.rows.get(index).ok_or("未找到这个车位")?;
        self.selected = Some(index);
        let op = self
            .mode
            .filter(|(house, _)| *house == row.house)
            .map_or(Operation::Call, |(_, op)| op);
        self.mode = Some((row.house, op));
        let slot = row.live.ok_or("此位置在当前存档没有可用车位或车辆")?;
        let car = roster.occupant(slot);
        if matches!(op, Operation::Park) {
            if car.is_some() {
                return Err("该车位已有车辆，请选择空位或使用覆盖车位".into());
            }
            return Ok(Action::Park(self.ctx.current_vehicle().unwrap_or(0), slot));
        }
        let key = car.ok_or("该车位为空")?.item.key;
        match op {
            Operation::Call => Ok(Action::Call(slot, key)),
            Operation::Delete => Ok(Action::Select(Edit::Delete, slot, key)),
            Operation::Replace => Ok(Action::Select(Edit::Replace, slot, key)),
            Operation::Park => unreachable!(),
        }
    }

    fn current_record<'a>(
        &self,
        g: &locate::Game,
        veh: u64,
        roster: &'a Roster,
    ) -> Result<Option<&'a Car>, String> {
        let summoned = self.summons.record_for(g, veh, roster);
        let linked = garage::linked_item(g, veh);
        let serial = garage::car_serial(g, veh);
        let mut matches = roster.cars.iter().filter(|car| {
            Some(car.item.key) == summoned
                || linked.is_some() && crate::mem::read::<Key>(car.item.ptr + 0x20) == linked
                || serial != 0 && crate::mem::read::<u32>(car.item.ptr + 0x5c) == Some(serial)
        });
        let first = matches.next();
        if matches.next().is_some() {
            return Err("当前车辆匹配多条记录，请重新选择".into());
        }
        Ok(first)
    }
    fn edit(
        &mut self,
        g: &locate::Game,
        ped: u64,
        all: &[garage::Item],
        roster: &Roster,
        kind: Edit,
        slot: Slot,
        previous: Confirmation,
    ) -> Result<String, String> {
        let car = roster.occupant(slot).ok_or("这个车位目前为空")?;
        let key = car.item.key;
        let model = car.item.hash;
        let dest = roster
            .garages
            .iter()
            .find(|d| d.place.item == car.item.parent);
        if dest.is_none() && !(kind == Edit::Delete && car.active) {
            return Err("请选择当前车库中已停放的车辆".into());
        }
        let owner = garage::character(g).ok_or("未能识别当前角色")?;
        if car.active && crate::mem::read::<u32>(car.item.ptr + 0x58) != Some(owner) {
            return Err("这是另一位角色的个人载具".into());
        }
        let parent = all
            .iter()
            .find(|i| i.ptr == car.item.parent)
            .ok_or("车辆位置已变化")?;
        let mut selection = Selection {
            edit: kind,
            ped,
            key,
            model,
            parent: parent.key,
            slot: car.item.slot,
            source: [0; 2],
            source_item: None,
            owner,
            record: crate::mem::read(car.item.ptr + 0x68).ok_or("未能读取车辆记录")?,
        };
        let mut seated = 0;
        let mut owned = None;
        let mut source_active = false;
        let prompt = match kind {
            Edit::Delete => format!(
                "删除 {}{}？在当前行再按一次确认键删除",
                car.name,
                if car.active {
                    "（手机个人载具）"
                } else {
                    ""
                }
            ),
            Edit::Replace => {
                seated = self.ctx.current_vehicle().unwrap_or_else(|| {
                    let (v, inside) = crate::menu::carried(g, ped);
                    if inside { v } else { 0 }
                });
                if seated == 0 || !spawn::is_live_vehicle(g, seated) {
                    return Err("请先坐进要存入车位的车辆".into());
                }
                selection.source = scriptthread::handle_of(g.base, seated);
                if selection.source == [0; 2] {
                    return Err("未识别当前车辆".into());
                }
                let name = garage::model_name(seated).ok_or("未识别当前车型")?;
                if let Some(c) = self.current_record(g, seated, roster)? {
                    if c.item.key == key {
                        return Err("当前乘坐的就是这辆车".into());
                    }
                    if c.active && crate::mem::read::<u32>(c.item.ptr + 0x58) != Some(owner) {
                        return Err("当前乘坐的是另一位角色的个人载具".into());
                    }
                    source_active = c.active;
                    if !c.parked && !c.active {
                        return Err("当前车辆没有可确认的车库位置".into());
                    }
                    owned = Some(c.item);
                }
                format!(
                    "用 {name}{} 覆盖 {} 的车位？在当前行再按一次确认键覆盖",
                    if source_active {
                        "（将从手机个人载具转为停放）"
                    } else {
                        ""
                    },
                    car.name
                )
            }
        };
        selection.source_item = owned.map(|i| (i.key, i.parent, i.slot));
        if !self.confirmation.press(previous, selection) {
            return Ok(prompt);
        }
        match kind {
            Edit::Delete => {
                gbt_edit::delete(g, ped, car.item)?;
                if car.active {
                    garage::hide_marker(owner);
                }
                Ok(format!("已删除 {}。请在游戏里保存进度。", car.name))
            }
            Edit::Replace => {
                let incoming = gbt_edit::replace(
                    g,
                    ped,
                    car,
                    dest.ok_or("车位已变化")?.place.property,
                    seated,
                    owner,
                    owned,
                )?;
                if source_active {
                    garage::hide_marker(owner);
                }
                let after = Roster::read(&garage::items(g, ped));
                let new_car = after
                    .occupant(slot)
                    .filter(|c| c.item.key == incoming)
                    .ok_or("覆盖已执行，尚未读回新车，请刷新车辆")?;
                let message = format!(
                    "{} 的车位现在是 {}。请在游戏里保存进度。",
                    car.name, new_car.name
                );
                Ok(message)
            }
        }
    }
    fn run(&mut self, g: &locate::Game, action: Action) -> Result<String, String> {
        if matches!(action, Action::Pick(i) if self.selected != Some(i)) {
            self.confirmation = Default::default();
        }
        let previous = if matches!(action, Action::Background) {
            Confirmation::default()
        } else {
            std::mem::take(&mut self.confirmation)
        };
        let ped = game::player_ped(g).map_err(|_| "请先进入单人存档")?;
        let all = garage::items(g, ped);
        if all.is_empty() {
            return Err("尚未读到角色物品栏，请等存档载入后刷新".into());
        }
        let roster = Roster::read(&all);
        self.sync(&roster);
        let action = match action {
            Action::Pick(index) => self.pick(index, &roster)?,
            other => other,
        };
        match action {
            Action::Pick(..) => unreachable!(),
            Action::Operate(house, op) => {
                self.mode = Some((house, op));
                self.selected = None;
                Ok(format!(
                    "{} · {}：请选择目标车位",
                    Roster::house_label(house),
                    op.label()
                ))
            }
            Action::Select(kind, slot, key) => {
                if roster.occupant(slot).map(|c| c.item.key) != Some(key) {
                    return Err("车辆已变化，正在更新菜单".into());
                }
                self.edit(g, ped, &all, &roster, kind, slot, previous)
            }
            Action::Refresh => {
                self.mode = None;
                self.selected = None;
                let slots = roster.slots();
                let total = slots
                    .iter()
                    .filter(|(s, _)| matches!(s, Slot::Parked(..)))
                    .count();
                let free = slots
                    .iter()
                    .filter(|(s, _)| matches!(s, Slot::Parked(..)) && roster.occupant(*s).is_none())
                    .count();
                Ok(format!(
                    "原生停车位 {total} 个，空位 {free} 个。进入房屋选择操作和车位。"
                ))
            }
            Action::Background => {
                let target = self
                    .selected
                    .and_then(|i| self.rows.get(i))
                    .and_then(|r| r.live)
                    .and_then(|s| roster.occupant(s))
                    .map(|c| (c.item.key, c.item.hash));
                if self.confirmation.invalidate(ped, target) {
                    self.status = "确认已取消。请重新选择目标车位。".into();
                }
                Ok(String::new())
            }
            Action::Call(slot, key) => {
                let car = roster
                    .occupant(slot)
                    .filter(|c| c.item.key == key)
                    .ok_or("车辆已变化，正在更新菜单")?;
                self.summons.call(g, ped, car, &roster)
            }
            Action::Park(v, ..) | Action::Claim(v) => {
                // Some Menyoo hosts do not report the occupied vehicle during a menu callback.
                let v = if v == 0 {
                    let (vehicle, seated) = crate::menu::carried(g, ped);
                    if !seated {
                        return Err("请先坐进目标车辆".into());
                    }
                    vehicle
                } else {
                    v
                };
                if !spawn::is_live_vehicle(g, v) {
                    return Err("请先坐进目标车辆".into());
                }
                let owner =
                    garage::character(g).ok_or("未能识别当前角色，请在单人自由行动时重试")?;
                let serial = garage::car_serial(g, v);
                let existing = self.current_record(g, v, &roster)?;
                if let Some(c) = existing {
                    if c.active && crate::mem::read::<u32>(c.item.ptr + 0x58) != Some(owner) {
                        return Err("这是另一位角色的活动个人载具".into());
                    }
                    if !c.parked && !c.active {
                        return Err("当前车辆的归属位置尚未识别".into());
                    }
                }
                let message = if let Action::Park(_, slot) = action {
                    let Slot::Parked(id, spot) = slot else {
                        return Err("请选择车库空位".into());
                    };
                    let dest = roster.destination(id).ok_or("当前存档没有这座车库")?;
                    let hash = garage::joaat(&format!("slotid_vehicle_{spot}"));
                    if !roster.slots().iter().any(|(s, _)| *s == slot)
                        || all
                            .iter()
                            .any(|i| i.parent == dest.place.item && i.slot == hash)
                    {
                        return Err("该车位已变化，请刷新后选择空位".into());
                    }
                    let ptr = match existing {
                        Some(c) => garage::move_car(
                            g,
                            ped,
                            c.item.ptr,
                            dest.place.item,
                            spot,
                            dest.place.property,
                        )?,
                        None => {
                            garage::park_world_car(
                                g,
                                ped,
                                v,
                                dest.place.item,
                                dest.place.property,
                                garage::joaat(&format!("slotid_vehicle_{spot}")),
                                owner,
                            )?
                            .0
                        }
                    };
                    let after = garage::items(g, ped);
                    after
                        .iter()
                        .find(|i| {
                            i.ptr == ptr
                                && i.parent == dest.place.item
                                && i.slot == garage::joaat(&format!("slotid_vehicle_{spot}"))
                        })
                        .ok_or("未确认车辆已入库，请刷新查看")?;
                    if existing.is_some_and(|car| car.active) {
                        garage::hide_marker(owner);
                    }
                    format!(
                        "已存入 {}（车位 {}）。请在游戏里保存进度。",
                        dest.label,
                        spot + 1
                    )
                } else {
                    match existing {
                        Some(c) if c.active => {}
                        Some(c) => {
                            garage::make_item_active(g, ped, c.item.ptr, v)?;
                        }
                        None => {
                            garage::make_active(g, ped, v)?;
                        }
                    }
                    let after = Roster::read(&garage::items(g, ped));
                    let live_key = garage::linked_item(g, v);
                    let personal = after
                        .cars
                        .iter()
                        .find(|c| {
                            c.active
                                && crate::mem::read::<u32>(c.item.ptr + 0x58) == Some(owner)
                                && (existing.is_some_and(|old| old.item.key == c.item.key)
                                    || (live_key.is_some()
                                        && crate::mem::read::<Key>(c.item.ptr + 0x20) == live_key)
                                    || (serial != 0
                                        && crate::mem::read::<u32>(c.item.ptr + 0x5c)
                                            == Some(serial)))
                        })
                        .ok_or("未确认个人载具登记，请刷新列表后检查")?;
                    let status = crate::gbt_summon::restore_marker(g, personal, v, owner);
                    format!("{} 已登记为手机个人载具。{status}", personal.name)
                };
                Ok(message)
            }
        }
    }
    fn reload(&mut self, g: &locate::Game, ped: u64) {
        let all = garage::items(g, ped);
        self.sync(&Roster::read(&all));
    }
}

fn init(ctx: PluginContext) -> Result<(), String> {
    if !ctx.has_v5() {
        return Err("车库需要 Menyoo 插件接口 v5".into());
    }
    let caps = ctx.list_trainer_capabilities().replace(' ', "");
    if !(caps.contains("\"mode\":\"trainer\"") || caps.contains("\"mode\":\"both\"")) {
        return Err("车库需要单人修改器模式".into());
    }
    let menu = ctx
        .register_submenu("我的车库", "游戏原生车库 · worldsmith by worldsmithh")
        .ok_or("无法注册车库菜单")?;
    let refresh = menu.on_action(
        "打开我的车库",
        "读取当前存档的车位、空位数和车名。",
        move || dispatch(ctx, Action::Refresh),
    );
    let claim = menu.on_action(
        "设为手机个人载具",
        "登记当前乘坐的车并恢复个人载具地图标志。",
        move || dispatch(ctx, Action::Claim(ctx.current_vehicle().unwrap_or(0))),
    );
    if refresh == 0 || claim == 0 {
        return Err("无法注册原生车库菜单".into());
    }
    let (tx, rx) = mpsc::sync_channel(2);
    let (notify, result) = mpsc::channel();
    let board = Arc::new(Mutex::new(display::Board::default()));
    let worker_board = Arc::clone(&board);
    let worker = thread::spawn(move || {
        let mut attached = None;
        let mut state = GarageMenu {
            ctx,
            menu,
            rows: Vec::new(),
            houses: HashMap::new(),
            selected: None,
            mode: None,
            status: String::new(),
            lines: String::new(),
            summons: Default::default(),
            confirmation: Default::default(),
        };
        lang::set_code("zh-CN");
        let mut last_session = MENU_SESSION.load(Ordering::Acquire);
        for (session, base, action) in rx {
            if session != MENU_SESSION.load(Ordering::Acquire) {
                continue;
            }
            if worker_board.lock().unwrap().reap() || session != last_session {
                state.confirmation = Default::default();
                state.selected = None;
                state.mode = None;
                last_session = session;
            }
            let quiet = matches!(action, Action::Background);
            let mut error = |msg: &str| {
                state.confirmation = Default::default();
                state.lines.clear();
                state.selected = None;
                state.mode = None;
                state.status = msg.to_owned();
                let mut board = worker_board.lock().unwrap();
                if session == MENU_SESSION.load(Ordering::Acquire) && board.is_open() {
                    let _ = board.show("我的车库", msg, None, "", false);
                }
                if !quiet {
                    let _ = notify.send((session, msg.to_owned()));
                }
            };
            if base == 0 || (quiet && ctx.local_ped().is_none()) {
                let _ = error("请先载入单人游戏");
                continue;
            }
            if attached.is_none() {
                if unsafe {
                    !windows_sys::Win32::System::LibraryLoader::GetModuleHandleW(
                        "worldsmith.dll\0"
                            .encode_utf16()
                            .collect::<Vec<_>>()
                            .as_ptr(),
                    )
                    .is_null()
                } {
                    let _ = error("请先停用独立版 WorldSmith 并重启游戏");
                    continue;
                }
                let Some(g) = locate::verified_host(base) else {
                    let _ = error("未识别受支持的游戏版本或尚未进入游戏");
                    continue;
                };
                gamethread::install(&g);
                scriptthread::install(&g);
                attached = Some(g);
            }
            if let Some(g) = &attached {
                if g.base != base || ctx.game_base() != base {
                    let _ = error("游戏版本已切换，请重新载入插件");
                    continue;
                }
                if let Action::Claim(v) = action {
                    if ctx.current_vehicle().unwrap_or(0) != v {
                        let _ = error("请坐进目标车辆后再操作");
                        continue;
                    }
                }
                let out =
                    std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| state.run(g, action)));
                let (message, valid) = match out {
                    Ok(Ok(v)) => (v, true),
                    Ok(Err(v)) => (v, false),
                    Err(_) => ("操作中断，请重新进入存档后再试".into(), false),
                };
                if !quiet && matches!(action, Action::Claim(..) | Action::Pick(..)) {
                    if let Ok(ped) = game::player_ped(g) {
                        state.reload(g, ped);
                    } else {
                        state.lines.clear();
                    }
                }
                if !quiet || !valid {
                    state.status = message.clone();
                }
                if quiet && !valid {
                    state.lines.clear();
                    state.selected = None;
                    state.mode = None;
                    state.confirmation = Default::default();
                }
                let mut board = worker_board.lock().unwrap();
                if session != MENU_SESSION.load(Ordering::Acquire) {
                    continue;
                }
                if !quiet || board.is_open() {
                    let mode = state.mode.map_or("我的车库", |(_, op)| op.label());
                    if let Err(err) =
                        board.show(mode, &state.status, state.selected, &state.lines, !quiet)
                    {
                        if !quiet {
                            let _ = notify.send((session, format!("车库显示窗：{err}")));
                        }
                    }
                }
                if !quiet {
                    let _ = notify.send((session, message));
                }
            }
        }
        if attached.is_some() {
            scriptthread::remove();
            gamethread::remove();
        }
    });
    *WORKER.lock().unwrap() = Some(Worker {
        tx,
        board,
        toggle_key: display::ToggleKey::new(),
        result,
        next_refresh: Instant::now(),
        thread: worker,
    });
    Ok(())
}
fn tick(ctx: PluginContext) {
    let mut guard = WORKER.lock().unwrap();
    let Some(w) = guard.as_mut() else { return };
    if w.toggle_key.pressed() {
        MENU_SESSION.fetch_add(1, Ordering::AcqRel);
        w.board.lock().unwrap().close();
    }
    for (session, message) in w.result.try_iter() {
        if session != MENU_SESSION.load(Ordering::Acquire) {
            continue;
        }
        ctx.log_info(&message);
        ctx.notify("我的车库", "", &message);
    }
    if Instant::now() >= w.next_refresh {
        w.next_refresh = Instant::now() + Duration::from_secs(4);
        let _ = w.tx.try_send((
            MENU_SESSION.load(Ordering::Acquire),
            ctx.game_base(),
            Action::Background,
        ));
    }
}
fn shutdown(_: PluginContext) {
    if let Some(w) = WORKER.lock().unwrap().take() {
        drop(w.tx);
        let _ = w.thread.join();
    }
}
define_menyoo_plugin! {
    name:"我的车库", version:"1.8.1", author:"A-FEI- · worldsmith by worldsmithh",
    description:"原生车库与游戏手机叫车 · worldsmith by worldsmithh",
    init:init, tick:Some(tick), shutdown:Some(shutdown),
}
