"""End-to-end bridge check with a private profile. No upstream binary runs.

Pass --live to query public release metadata using the helper's initial
TLS settings, before any other command can have initialized the updater.
"""
import argparse
import json
import os
from pathlib import Path
import subprocess
import tempfile

BASE = Path(__file__).resolve().parents[3]


def main(live):
    with tempfile.TemporaryDirectory(prefix="gbt-native-") as temp:
        folder = Path(temp)
        home = folder / 'install'
        home.mkdir()
        env = dict(os.environ, LOCALAPPDATA=str(folder / 'local'), APPDATA=str(folder / 'roaming'),
                   USERPROFILE=str(folder / 'profile'))

        def call(action, track='', op='', value='', *, reject=False):
            query = json.dumps(dict(track=track, op=op, value=value)) if track else ''
            result = subprocess.run([str(BASE / 'obj/GbtTools.exe'), '--gbt', str(home / 'launcher.exe'),
                                     action, query, '', 'series-s'], env=env, cwd=home,
                                    capture_output=True, encoding='utf-8-sig', timeout=150)
            if reject:
                assert result.returncode != 0
                return
            assert result.returncode == 0, result.stderr
            return json.loads(result.stdout)

        data = call('state')
        assert not set(t['id'] for t in data['tracks']).intersection({'enginehook', 'darner', 'suspect-native', 'tequila'})
        routes = {r['id']: r for r in data['nativeRoutes']}
        assert set(routes) == {'enginehook', 'darner', 'suspect-native', 'tequila'}
        assert {v['id'] for v in routes['enginehook']['variants']} == {'zh', 'nvidia', 'standard', 'amd'}
        assert not any(r['installed'] for r in routes.values())
        for id in routes:
            call('workspace', id, 'native-install', '../bad', reject=True)
            call('select', id, reject=True)
        assert not (folder / 'bad').exists()
        assert call('state')['track'] == data['track']
        existing = home / 'Darner'
        existing.mkdir()
        guard = existing / 'example.txt'
        guard.write_bytes(b'keep')
        call('workspace', 'darner', 'native-install', reject=True)
        assert guard.read_bytes() == b'keep' and list(existing.iterdir()) == [guard]
        print('PASS standalone catalog and write isolation')
        if live:
            offer = call('workspace', 'victory', 'offer', 'manual')
            assert offer['tag'].startswith('v3.'), offer['tag']
            print('PASS Bogdy AMD catalog', offer['tag'])
            for id in routes:
                for edition in (['zh', 'nvidia'] if id == 'enginehook' else ['']):
                    result = call('workspace', id, 'native-check', edition)
                    assert result
                    print('PASS', id, edition, result)


if __name__ == '__main__':
    arguments = argparse.ArgumentParser()
    arguments.add_argument('--live', action='store_true')
    main(arguments.parse_args().live)
