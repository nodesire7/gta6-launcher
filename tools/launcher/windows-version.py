"""Keep the Windows FileVersion string compatible with the original .NET updater."""
import sys
from pathlib import Path

import pefile
import win32api
from PyInstaller.utils.win32 import versioninfo


def set_file_version(exe):
    with pefile.PE(str(exe), fast_load=True) as pe:
        pe.parse_data_directories(directories=[pefile.DIRECTORY_ENTRY['IMAGE_DIRECTORY_ENTRY_RESOURCE']])
        group = next(entry for entry in pe.DIRECTORY_ENTRY_RESOURCE.entries if entry.id == 16)
        entries = []
        for resource in group.directory.entries:
            for language in resource.directory.entries:
                record = language.data.struct
                info = versioninfo.VSVersionInfo()
                info.fromRaw(pe.get_data(record.OffsetToData, record.Size))
                ms, ls = info.ffi.fileVersionMS, info.ffi.fileVersionLS
                value = f'{ms >> 16}.{ms & 65535}.{ls >> 16}.{ls & 65535}'
                for block in info.kids:
                    if isinstance(block, versioninfo.StringFileInfo):
                        for table in block.kids:
                            for field in table.kids:
                                if field.name == 'FileVersion':
                                    field.val = value
                entries.append((resource.id, language.id, info.toRaw()))
        if pe.get_overlay():
            raise ValueError('Set the version before appending an overlay or signing the executable')
    handle = win32api.BeginUpdateResource(str(exe), False)
    try:
        for name, lang, data in entries:
            win32api.UpdateResource(handle, 16, name, data, lang)
    except BaseException:
        win32api.EndUpdateResource(handle, True)
        raise
    win32api.EndUpdateResource(handle, False)


if __name__ == '__main__':
    set_file_version(Path(sys.argv[1]))
