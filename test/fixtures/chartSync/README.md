# Chart sync fixtures

The example the three chart sync tracks share (docs/superpowers/specs/2026-11-29-chart-sync-app-design.md,
section 13): one `GET /chart-sync/api/state?v=1` reply and the two modules it lists, so the
projection (track A), the mock server (track A) and the chart page (track B) agree on one document.

- `state-reply.json`: the server design's example (openalgo `docs/prd/chart-sync.md` "The document",
  feat/chart-sync at 6a531eda9) widened to cover the projection rules: the setup pane `p0` with a
  built-in study (`rsi`), a built-in id a custom module replaced on the web (`ema`, from
  `my_ema.js`, which the server does not list), an OpenScript study, a custom indicator and one
  whose file the server skipped for a credential (`oi_feed`); a second pane `p1` whose drawings
  include a study-pane drawing, a screen-fixed one, an id clash and an exact duplicate; an encoded
  key (`NSE:M%26M`), an emptied entry (`NSE:SBIN`) and a group with a member that is gone.
- `modules/vwap_bands.js`, `modules/rsi_div.oscript`: the bytes the manifest's hashes name
  (`shasum -a 256`). `rsi_div.oscript` compiles with openalgo-script 0.9.0.

The settings, drawing tools and plot types are written to the library's documented shapes; a track
that finds one the library refuses fixes the fixture in its own commit and says so.

- The drawing tools are openalgo-charts 2.7.5's own ids, `trend-line`, `horizontal-line` and `text`
  (`dist/openalgo-charts.draw.mjs`). The first fixture said `trendline` and `horizontal`: the widget
  keeps such a drawing as data and never draws it, and its rail drops such a favourite. Fixed in the
  final review's fix wave; the chart page's test checks that every restored drawing's tool is one
  the widget has (`hasDrawingTool`).
- The manifest is the server's listing, with the custom indicator `vwap_bands.js` in `indicators`.
  OpenAlgo 2.0.3.7 sends a device none: its `device_manifest` moves each indicator to `skipped` as
  `{file, reason: "not_on_devices"}`, and the mock does the same on its device routes.
