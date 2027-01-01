The v2.37.1 Windows GUI and launcher backend are adapted from
[Vodka Continued 1.1.5 by ClemEsBot1 and contributors](https://git.gtahub.st/ClemEsBot1/vodka-continued/src/commit/c978c8851fe659db5a63454476f54d959ac47920/launcher),
built on VODKA by skuza and contributors, GPL-3.0-or-later.
The import started at 1.0.2. Updates through 1.1.5 include the launcher, shared
settings, Native integration, multiplayer and test fixtures. See the
[Native and Legacy translation build notes](../vodka-continued-zh/README.md)
for the source revision, licensing, patch and independent build instructions. There is no configured report service.
The Chinese integration adds track switching, translation overlays, launch plans,
extensions, independent launcher updates and per-user proxy settings.
See [upstream attribution](continued-official/README.md) and [license](continued-official/LICENSE).

GUI based on [skuza-oss/vodka v0.5.5](https://github.com/skuza-oss/vodka/tree/8c65543e1b02bdb7c3c84e28a6f285f5685c7121), licensed under GPL-3.0 (see LICENSE). This derivative integrates the Chinese launcher runtime tracks, updates, tools and shared save directory with the upstream Tauri launcher.

VODKA runtime integration, settings, diagnostics, mods and release management have been adapted to [v0.7.0](https://github.com/skuza-oss/vodka/releases/tag/v0.7.0).

The Dawn interface, launcher settings, profiles, VIrage benchmark integration,
save management and graphics support are adapted from
[skuza-oss/vodka v0.9.0](https://github.com/skuza-oss/vodka/tree/e71f45ab581e2a6e4562e3dd4413ee72a29add5b/launcher),
GPL-3.0-or-later. This build keeps the Chinese multi-track tools, shared
save selection and local integrations. The optional VIrage runner is fetched
separately on demand.

For the localized runtime patch and offline packaging with
`build.ps1 -VodkaZhRuntime090 <path>`, see [vodka-zh](../vodka-zh/README.md).
The official runtime remains separate.
