//! FasterMP, a multiplayer mod by other authors, an optional download.
//!
//! It is not part of this package. The launcher fetches its two files from
//! FasterMP's own site, and only when the player installs it. The game loads
//! them only in a start by Play online ([`prepare`]), never in another. Its
//! releases come every few days and servers want a matching one, so no fixed
//! checksum is kept here: the release key FasterMP publishes with its source
//! must have signed the manifest that names both files. From then on the mod
//! updates itself, with the same key.
use std::io::Read;
use std::time::Duration;

use serde::Deserialize;

use super::*;

const FROM: &str = "https://fastermp.app/downloads";
/// `RELEASE_KEY` in FasterMP's `crates/larp-net/src/update.rs` (Ed25519).
const RELEASE_KEY: [u8; 32] = [
    0x4f, 0xf8, 0x60, 0xb1, 0xfa, 0xc6, 0x1c, 0xad, 0x8b, 0xdd, 0xc5, 0xd7, 0x49, 0x29, 0xec, 0x74, //
    0x0d, 0xf2, 0xa8, 0x15, 0x06, 0xe2, 0x0d, 0x71, 0xad, 0x83, 0x09, 0xef, 0xe2, 0x6e, 0x03, 0x77,
];
/// The first release offered here. An older one, though signed, is refused.
const OLDEST: u32 = 214;
const CLIENT: &str = "sixm.dll";
/// Goes first: without it the client does nothing.
const HOST: &str = "sixm_host.dll";
const FILES: [&str; 2] = [HOST, CLIENT];
/// Without it the game leaves FasterMP out (`PLAY_ONLINE` in `apps/larp/src/mods.rs` and
/// `native/crates/hustler-pc/src/mods.rs`). No `LARP_` name: those count for the shader caches.
const PLAY_ONLINE: &str = "VODKA_PLAY_ONLINE";
/// Turns off FasterMP's usage counts.
const NO_ANALYTICS: &str = "FASTERMP_NO_ANALYTICS";
/// Tells the mod to take the server from [`JOIN_FILE`] at this start.
const LAUNCH_JOIN: &str = "SIXM_LAUNCH_JOIN";
const JOIN_FILE: &str = "launch-join.txt";
const NAME_FILE: &str = "name.txt";
const LIST: &str = "https://fastermp.app/api/servers";

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FasterMp {
    /// Both files are there, maybe parked by a mod profile.
    pub installed: bool,
    /// Play online can load both as they are.
    pub enabled: bool,
}

#[derive(Deserialize)]
struct Manifest {
    build: u32,
    sha256: String,
    host_sha256: String,
}

fn file<'a>(mods: &'a [ModEntry], name: &str) -> Option<&'a ModEntry> {
    mods.iter().find(|m| m.name.eq_ignore_ascii_case(name) && !m.shadowed)
}

pub(super) fn status(mods: &[ModEntry]) -> Option<FasterMp> {
    if !cfg!(windows) {
        return None;
    }
    let found = FILES.map(|name| file(mods, name));
    Some(FasterMp {
        installed: found.iter().all(Option::is_some),
        enabled: found.iter().all(|m| m.is_some_and(|m| m.enabled)),
    })
}

/// Whether this is one of FasterMP's files. The Multiplayer page has them, not the list of mods.
pub(super) fn owns(name: &str) -> bool {
    cfg!(windows) && FILES.iter().any(|own| own.eq_ignore_ascii_case(name))
}

/// Lets the game load FasterMP if Play online starts it, with its usage counts off.
pub(crate) fn prepare(config: &Config, game: &mut std::process::Command) {
    game.env_remove(PLAY_ONLINE).env_remove(LAUNCH_JOIN);
    if !config.online || !cfg!(windows) {
        return;
    }
    game.env(PLAY_ONLINE, "1").env(NO_ANALYTICS, "1");
    if data_dir().is_some_and(|dir| dir.join(JOIN_FILE).is_file()) {
        game.env(LAUNCH_JOIN, "1");
    }
}

/// Where the mod keeps the player's name and choices, in every runner.
fn data_dir() -> Option<PathBuf> {
    env::var_os("LOCALAPPDATA").map(PathBuf::from).filter(|p| p.is_absolute()).map(|p| p.join("larp").join("mods-data").join("sixm"))
}

/// The rules of the mod's own first screen: 3 to 16 English letters and digits, with
/// single spaces, `_` and `-` inside.
fn name_fits(name: &str) -> bool {
    let b = name.as_bytes();
    (3..=16).contains(&b.len())
        && b[0].is_ascii_alphanumeric()
        && b[b.len() - 1].is_ascii_alphanumeric()
        && b.iter().all(|c| c.is_ascii_alphanumeric() || matches!(c, b' ' | b'_' | b'-'))
        && !name.contains("  ")
        && !["player", "unnamed"].contains(&name.to_ascii_lowercase().as_str())
}

/// The name other players see, if one was chosen here or in the game.
pub fn name() -> Option<String> {
    let mut text = String::new();
    fs::File::open(data_dir()?.join(NAME_FILE)).ok()?.take(64).read_to_string(&mut text).ok()?;
    Some(text.trim().to_owned()).filter(|name| name_fits(name))
}

pub fn set_name(name: &str) -> Result<()> {
    save_name(&data_dir().context("LOCALAPPDATA is not set")?, name)
}

fn save_name(dir: &Path, name: &str) -> Result<()> {
    ensure!(name_fits(name), "Use 3 to 16 English letters or digits. Spaces, _ and - are allowed inside.");
    fs::create_dir_all(dir)?;
    quit_game::write(&dir.join(NAME_FILE), name.as_bytes())
}

/// A server on FasterMP's public list. Its texts come from strangers.
#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Server {
    name: String,
    description: String,
    tags: Vec<String>,
    players: u32,
    max_players: u32,
    join: String,
    fingerprint: String,
    mode: Mode,
}

/// What a server's entry is for. One server can have an entry for each.
#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "lowercase")]
enum Mode {
    Free,
    Story,
    Any,
}

impl Mode {
    /// As `mode` in the mod's `ui/list.rs`: it joins only an entry whose name says
    /// the same as the choice.
    fn of(name: &str) -> Self {
        match name.rsplit_once(" (") {
            Some((_, end)) if end.eq_ignore_ascii_case("story mode)") => Self::Story,
            Some((_, end)) if end.eq_ignore_ascii_case("free roam)") => Self::Free,
            _ => Self::Any,
        }
    }
}

/// The server to join once the world is there.
#[derive(Debug, Deserialize)]
pub struct Choice {
    join: String,
    fingerprint: String,
    mode: Mode,
}

fn address_fits(join: &str) -> bool {
    join.len() <= 262
        && join.rsplit_once(':').is_some_and(|(host, port)| !host.is_empty() && port.parse::<u16>().is_ok_and(|p| p != 0))
        && join.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'-' | b':' | b'[' | b']' | b'_'))
}

fn fingerprint_fits(hex: &str) -> bool {
    hex.len() == 64 && hex.bytes().all(|b| b.is_ascii_hexdigit())
}

pub fn servers() -> Result<Vec<Server>> {
    let body = get(LIST, 4 * 1024 * 1024, Duration::from_secs(20)).context("Loading the server list")?;
    parse_servers(&body)
}

/// The fullest first. Entries that could not be joined are left out.
fn parse_servers(body: &[u8]) -> Result<Vec<Server>> {
    #[derive(Deserialize)]
    #[serde(default)]
    #[derive(Default)]
    struct Row {
        name: String,
        description: String,
        tags: Vec<String>,
        players: Vec<serde::de::IgnoredAny>,
        player_count: Option<u32>,
        max_players: u32,
        join: String,
        fingerprint: String,
    }
    #[derive(Deserialize)]
    struct List {
        servers: Vec<serde_json::Value>,
    }
    let tidy = |text: &str, most: usize| -> String {
        text.split(|c: char| c.is_whitespace() || c.is_control()).filter(|w| !w.is_empty()).collect::<Vec<_>>().join(" ").chars().take(most).collect()
    };
    let list: List = serde_json::from_slice(body).context("Reading the server list")?;
    let mut servers: Vec<Server> = list
        .servers
        .into_iter()
        .filter_map(|row| serde_json::from_value::<Row>(row).ok())
        .filter(|row| address_fits(&row.join) && fingerprint_fits(&row.fingerprint))
        .map(|row| Server {
            mode: Mode::of(&row.name),
            name: tidy(&row.name, 80),
            description: tidy(&row.description, 200),
            tags: row.tags.iter().map(|tag| tidy(tag, 24)).filter(|tag| !tag.is_empty() && tag != "first-join-v1").take(6).collect(),
            players: row.player_count.unwrap_or(0).max(row.players.len() as u32).min(row.max_players),
            max_players: row.max_players,
            join: row.join,
            fingerprint: row.fingerprint,
        })
        .filter(|server| !server.name.is_empty())
        .collect();
    servers.sort_by_key(|server| std::cmp::Reverse(server.players));
    Ok(servers)
}

/// Names the server for the next start, or none. The mod reads the file once,
/// and only within 15 minutes.
pub fn join_at_start(choice: Option<&Choice>) -> Result<()> {
    match (data_dir(), choice) {
        (Some(dir), choice) => save_choice(&dir, choice),
        (None, None) => Ok(()),
        (None, Some(_)) => bail!("LOCALAPPDATA is not set"),
    }
}

fn save_choice(dir: &Path, choice: Option<&Choice>) -> Result<()> {
    let file = dir.join(JOIN_FILE);
    let Some(choice) = choice else {
        return match fs::remove_file(&file) {
            Err(error) if error.kind() != io::ErrorKind::NotFound => Err(error).with_context(|| format!("Removing {}", file.display())),
            _ => Ok(()),
        };
    };
    ensure!(address_fits(&choice.join) && fingerprint_fits(&choice.fingerprint), "This server cannot be joined from here.");
    fs::create_dir_all(dir)?;
    let mode = match choice.mode {
        Mode::Free => "free",
        Mode::Story => "story",
        Mode::Any => "any",
    };
    quit_game::write(&file, format!("{} {} {mode}", choice.join, choice.fingerprint.to_ascii_lowercase()).as_bytes())
}

/// Puts both files where the game finds them. Downloads only what is not there yet.
pub fn install(config: &Config) -> Result<()> {
    ensure!(cfg!(windows), "FasterMP is available on Windows only");
    install_from(config, &RELEASE_KEY, fetch)
}

fn scan_mods(config: &Config) -> Vec<ModEntry> {
    let mut warnings = Vec::new();
    native_mods(&native_folders(config, extra_dir(config), &mut warnings), &mut warnings)
}

fn install_from(config: &Config, key: &[u8; 32], fetch: impl Fn(&str, u64) -> Result<Vec<u8>>) -> Result<()> {
    let mods = scan_mods(config);
    let missing: Vec<&str> = FILES.into_iter().filter(|name| file(&mods, name).is_none()).collect();
    if !missing.is_empty() {
        // Beside the other file, if a player's own copy is half there.
        let dir = match FILES.iter().find_map(|name| file(&mods, name)) {
            Some(other) => other.folder.clone(),
            None => runner(config)?.join("mods"),
        };
        // Both files, also when one is missing: they belong to one release.
        // Have everything before the first change.
        let files = release(key, fetch)?;
        create_dir(&dir)?;
        for (name, bytes) in files {
            let parked = file(&mods, name).filter(|m| !m.enabled).map(|m| m.path.clone());
            quit_game::write(&parked.unwrap_or_else(|| dir.join(name)), &bytes)?;
        }
    }
    for name in FILES {
        if let Some(entry) = file(&scan_mods(config), name).filter(|m| !m.enabled) {
            set_enabled(config, &entry.path, true)?;
        }
    }
    Ok(())
}

/// Both files of the latest release, checked against what the key signed.
fn release(key: &[u8; 32], fetch: impl Fn(&str, u64) -> Result<Vec<u8>>) -> Result<[(&'static str, Vec<u8>); 2]> {
    const TEXT: u64 = 4096;
    const LIMIT: u64 = 64 * 1024 * 1024;
    let manifest = signed(key, &fetch("update.json", TEXT)?, &fetch("update.sig", TEXT)?)?;
    let load = |name: &'static str, sha256: &str| -> Result<(&'static str, Vec<u8>)> {
        let bytes = fetch(name, LIMIT)?;
        ensure!(
            bytes.starts_with(b"MZ") && format!("{:x}", Sha256::digest(&bytes)).eq_ignore_ascii_case(sha256),
            "The FasterMP download is not the expected file. Nothing was changed."
        );
        Ok((name, bytes))
    };
    Ok([load(HOST, &manifest.host_sha256)?, load(CLIENT, &manifest.sha256)?])
}

fn signed(key: &[u8; 32], manifest: &[u8], signature: &[u8]) -> Result<Manifest> {
    use ring::signature::{ED25519, UnparsedPublicKey};
    const UNSIGNED: &str = "The FasterMP download is not signed by its authors. Nothing was changed.";
    let text = std::str::from_utf8(signature).unwrap_or_default().trim();
    ensure!(text.len() == 128 && text.bytes().all(|b| b.is_ascii_hexdigit()), UNSIGNED);
    let signature: Vec<u8> = (0..64).map(|i| u8::from_str_radix(&text[2 * i..2 * i + 2], 16)).collect::<Result<_, _>>()?;
    ensure!(UnparsedPublicKey::new(&ED25519, key).verify(manifest, &signature).is_ok(), UNSIGNED);
    let manifest: Manifest = serde_json::from_slice(manifest).context("Reading FasterMP's release")?;
    ensure!(manifest.build >= OLDEST, UNSIGNED);
    Ok(manifest)
}

fn fetch(name: &str, limit: u64) -> Result<Vec<u8>> {
    get(&format!("{FROM}/{name}"), limit, Duration::from_secs(600)).context("Downloading FasterMP")
}

fn get(url: &str, limit: u64, within: Duration) -> Result<Vec<u8>> {
    let client = crate::gbt_network::blocking(url)?
        .https_only(true)
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(10))
        .timeout(within)
        .user_agent(format!("VODKA-Launcher/{}", crate::updater::CURRENT_VERSION))
        .build()?;
    let response = client.get(url).send()?.error_for_status()?;
    ensure!(response.status().is_success(), "Unexpected redirect");
    let mut bytes = Vec::new();
    response.take(limit + 1).read_to_end(&mut bytes)?;
    ensure!(bytes.len() as u64 <= limit, "Unexpected size of {url}");
    Ok(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;
    use ring::signature::{Ed25519KeyPair, KeyPair};

    struct Setup {
        _temp: tempfile::TempDir,
        mods: PathBuf,
        config: Config,
    }

    fn setup() -> Setup {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().join("runner");
        fs::create_dir(&root).unwrap();
        let mut config = Config::default();
        config.paths.larp_exe = root.join("vodka-continued.exe");
        fs::write(&config.paths.larp_exe, []).unwrap();
        Setup { _temp: temp, mods: root.join("mods"), config }
    }

    fn pair() -> Ed25519KeyPair {
        Ed25519KeyPair::from_seed_unchecked(&[7; 32]).unwrap()
    }

    fn key() -> [u8; 32] {
        pair().public_key().as_ref().try_into().unwrap()
    }

    /// A site with one release, signed with the key of the tests.
    fn site(build: u32) -> impl Fn(&str, u64) -> Result<Vec<u8>> {
        let sha = |bytes: &[u8]| format!("{:x}", Sha256::digest(bytes));
        let manifest = format!(
            r#"{{"build":{build},"host_sha256":"{}","servers":{{}},"sha256":"{}"}}"#,
            sha(b"MZ host"),
            sha(b"MZ client")
        );
        let signature: String = pair().sign(manifest.as_bytes()).as_ref().iter().map(|b| format!("{b:02x}")).collect();
        move |name, _| {
            Ok(match name {
                "update.json" => manifest.clone().into_bytes(),
                "update.sig" => format!("{signature}\n").into_bytes(),
                HOST => b"MZ host".to_vec(),
                CLIENT => b"MZ client".to_vec(),
                _ => bail!("no {name}"),
            })
        }
    }

    fn never(name: &str, _: u64) -> Result<Vec<u8>> {
        panic!("downloaded {name} again")
    }

    fn state(config: &Config) -> FasterMp {
        status(&scan_mods(config)).unwrap()
    }

    #[test]
    #[cfg(windows)]
    fn it_installs_two_files_and_takes_parked_ones_back_without_another_download() {
        let s = setup();
        assert_eq!(state(&s.config), FasterMp { installed: false, enabled: false });
        install_from(&s.config, &key(), site(OLDEST)).unwrap();
        assert_eq!(state(&s.config), FasterMp { installed: true, enabled: true });
        assert_eq!(fs::read(s.mods.join(CLIENT)).unwrap(), b"MZ client");
        assert_eq!(fs::read_dir(&s.mods).unwrap().count(), 2);
        // What the mod's own updater put there stays.
        fs::write(s.mods.join(CLIENT), b"MZ newer").unwrap();
        // As a new mod profile does.
        for name in FILES {
            set_enabled(&s.config, &s.mods.join(name), false).unwrap();
        }
        assert_eq!(state(&s.config), FasterMp { installed: true, enabled: false });
        install_from(&s.config, &key(), never).unwrap();
        assert!(state(&s.config).enabled);
        assert_eq!(fs::read(s.mods.join(CLIENT)).unwrap(), b"MZ newer");
        // No switch for it among the other mods.
        fs::write(s.mods.join("menu.dll"), b"MZ").unwrap();
        let names: Vec<_> = list(&s.config).mods.into_iter().map(|m| m.name).collect();
        assert_eq!(names, ["menu.dll"]);
    }

    #[test]
    #[cfg(windows)]
    fn only_play_online_lets_the_game_load_it() {
        let mut s = setup();
        install_from(&s.config, &key(), site(OLDEST)).unwrap();
        let env = |config: &Config| {
            let mut game = std::process::Command::new("game");
            prepare(config, &mut game);
            [PLAY_ONLINE, NO_ANALYTICS].map(|key| game.get_envs().any(|(name, value)| name == key && value.is_some()))
        };
        assert_eq!(env(&s.config), [false, false]);
        s.config.online = true;
        assert_eq!(env(&s.config), [true, true]);
        // Neither the settings file nor a page's settings can turn it on.
        let saved = serde_json::to_value(&s.config).unwrap();
        assert!(saved.get("online").is_none());
        assert!(!serde_json::from_value::<Config>(saved).unwrap().online);
    }

    #[test]
    #[cfg(windows)]
    fn a_missing_file_is_added_beside_the_players_own_copy() {
        let mut s = setup();
        let extra = s._temp.path().join("my mods");
        fs::create_dir(&extra).unwrap();
        s.config.paths.mods_dir = extra.clone();
        fs::write(extra.join("sixm.dll.disabled"), b"MZ old").unwrap();
        install_from(&s.config, &key(), site(OLDEST)).unwrap();
        assert!(state(&s.config).enabled);
        assert_eq!(fs::read(extra.join(CLIENT)).unwrap(), b"MZ client");
        assert!(extra.join(HOST).exists() && !s.mods.exists());
        assert_eq!(fs::read_dir(&extra).unwrap().count(), 2);
    }

    #[test]
    fn nothing_changes_unless_the_key_signed_both_files() {
        let s = setup();
        let good = site(OLDEST);
        let with = |name: &'static str, bytes: &'static [u8]| {
            let good = &good;
            move |asked: &str, limit| if asked == name { Ok(bytes.to_vec()) } else { good(asked, limit) }
        };
        let refused = |result: Result<()>| {
            let why = result.unwrap_err().to_string();
            assert!(why.ends_with("Nothing was changed."), "{why}");
            assert!(!s.mods.exists());
        };
        refused(install_from(&s.config, &key(), with(CLIENT, b"MZ another")));
        refused(install_from(&s.config, &key(), with(HOST, b"MZ another")));
        refused(install_from(&s.config, &key(), with("update.sig", b"00")));
        refused(install_from(&s.config, &key(), with("update.json", br#"{"build":999,"sha256":"","host_sha256":""}"#)));
        refused(install_from(&s.config, &key(), site(OLDEST - 1)));
        refused(install_from(&s.config, &RELEASE_KEY, &good));
        assert!(install_from(&s.config, &key(), |_, _| bail!("offline")).is_err());
        assert!(!s.mods.exists());
    }

    /// The manifest of build 214 and its signature, as published on 2026-12-28.
    #[test]
    fn the_published_release_is_signed_with_the_key() {
        let manifest = br#"{"build":214,"host_sha256":"e0425a709b9c8a524e3d43d4de42dd99fd14444c03f85a271afe26273ae18d41","servers":{"sixm-server-linux-x86_64":"61cec2b79ad2b095dcaa51db6ae2f71470ee77b3f86d5ee658694fc67682575f","sixm-server.exe":"0122708681c000e7c86885106be0a93895eee0c93dbbf87b67da19724128e4a7"},"sha256":"c10d36f76b7bd0e8ff12d1824d28e95e455a114b80836b188f3ba3ffaba64061"}"#;
        let signature = b"46c481a8deb20e477dde866a4eaef1a98a59c8b7ec36220e13e83378dbd2656e9cd81b15bbaa44081808bb2051e84780b5e949be426ee14bd31db00d17410000";
        assert_eq!(signed(&RELEASE_KEY, manifest, signature).unwrap().build, 214);
    }

    #[test]
    fn a_name_is_saved_as_the_mod_reads_it() {
        let dir = tempfile::tempdir().unwrap();
        let dir = dir.path().join("larp/mods-data/sixm");
        for bad in ["", "ab", "a-very-long-name-x", "-abc", "abc_", "a  b", "Player", "unnamed", "Zoë", "a\nb"] {
            assert!(save_name(&dir, bad).is_err(), "{bad}");
        }
        assert!(!dir.exists());
        for good in ["abc", "Alex Rivera", "a_b-c 9", "Sixteen letters1"] {
            save_name(&dir, good).unwrap();
            assert_eq!(fs::read_to_string(dir.join(NAME_FILE)).unwrap(), good);
        }
    }

    #[test]
    fn a_chosen_server_is_handed_over_once_and_taken_back() {
        let dir = tempfile::tempdir().unwrap();
        let choice = |join: &str, fingerprint: String| Choice { join: join.into(), fingerprint, mode: Mode::Any };
        save_choice(dir.path(), Some(&choice("play.example.com:30120", "AB".repeat(32)))).unwrap();
        // `<address> <fingerprint> any`, as `parse` in the mod's launch.rs takes it.
        assert_eq!(fs::read_to_string(dir.path().join(JOIN_FILE)).unwrap(), format!("play.example.com:30120 {} any", "ab".repeat(32)));
        save_choice(dir.path(), Some(&Choice { mode: Mode::Story, ..choice("[::1]:1", "ab".repeat(32)) })).unwrap();
        assert!(fs::read_to_string(dir.path().join(JOIN_FILE)).unwrap().ends_with(" story"));
        for bad in [choice("a b:1", "ab".repeat(32)), choice("host", "ab".repeat(32)), choice("host:0", "ab".repeat(32)), choice("host:1", "ab".into())] {
            assert!(save_choice(dir.path(), Some(&bad)).is_err());
        }
        save_choice(dir.path(), None).unwrap();
        save_choice(dir.path(), None).unwrap();
        assert!(!dir.path().join(JOIN_FILE).exists());
    }

    #[test]
    fn the_server_list_keeps_what_can_be_joined_with_the_fullest_first() {
        let print = "ab".repeat(32);
        let body = format!(r#"{{"servers":[
            {{"name":" One\n two ","join":"1.2.3.4:30120","fingerprint":"{print}","players":["a"],"max_players":32,"tags":["rp","first-join-v1"]}},
            {{"name":"Full","join":"[::1]:30120","fingerprint":"{print}","player_count":99,"players":[],"max_players":16}},
            {{"name":"No print","join":"1.2.3.4:1","fingerprint":"x","max_players":1}},
            {{"name":"Odd host","join":"a b:1","fingerprint":"{print}","max_players":1}},
            {{"name":7}}, {{"name":"","join":"1.2.3.4:1","fingerprint":"{print}"}}]}}"#);
        let servers = parse_servers(body.as_bytes()).unwrap();
        let shown: Vec<_> = servers.iter().map(|s| (s.name.as_str(), s.players, s.tags.len())).collect();
        assert_eq!(shown, [("Full", 16, 0), ("One two", 1, 1)]);
        assert!(parse_servers(b"<html>").is_err());
        // The mode is read from the whole name, also where the shown one is cut.
        let long = format!("{} (free roam)", "x".repeat(100));
        for (name, mode) in [("A (Free Roam)", Mode::Free), ("A (story mode)", Mode::Story), ("A (Free Roam) EU", Mode::Any), ("A", Mode::Any), (long.as_str(), Mode::Free)] {
            let body = format!(r#"{{"servers":[{{"name":"{name}","join":"1.2.3.4:1","fingerprint":"{print}"}}]}}"#);
            assert_eq!(parse_servers(body.as_bytes()).unwrap()[0].mode, mode, "{name}");
        }
    }

    #[test]
    #[ignore = "downloads from fastermp.app"]
    fn the_published_release_downloads() {
        release(&RELEASE_KEY, fetch).unwrap();
    }
}
