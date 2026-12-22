@area:tools
Feature: Tools
  Eighteen tools in the Tools tab. Option Chain and Arbitrage are native; the other sixteen are
  OpenAlgo web's own tool pages, whose figures the phone computes from /api/v1 data, inside a
  WebView that reaches only its allowlisted routes and never holds the token.

  Background:
    Given the phone is signed in with Trading on the live feed

  @MOB-TL-01 @unit:src/features/tools/tools.test.tsx
  Scenario: The Tools tab lists 18 tools in three groups
    When the trader opens the Tools tab
    Then it shows "Option chain & trading", "Options analytics" and "Portfolio & research"
    And Option Chain is first, every tool is in exactly one group, and all 18 open

  @MOB-TL-01 @unit:src/features/tools/tools.test.tsx
  Scenario Outline: A tool the server cannot serve says why
    Given the server is OpenAlgo <version>
    When the trader looks at <tool>
    Then the tile says it needs OpenAlgo <needs> and does not open

    Examples:
      | version  | tool                 | needs   |
      | 2.0.0.0  | Portfolio Backtester | 2.0.1.8 |
      | 2.0.0.0  | SIP Backtester       | 2.0.1.8 |
      | 2.0.0.0  | Portfolio Analyzer   | 2.0.1.8 |
      | 2.0.2.0  | Sector Rotation      | 2.0.3.0 |

  @MOB-TL-02 @MOB-NFR-SEC-06 @e2e:tools-maxpain.yaml @unit:src/features/tools/tools.test.tsx
  Scenario: Max Pain computes its figure on the phone
    When the trader opens Max Pain
    Then the tool becomes ready and shows its max pain strike, computed on the device
    And the page reports no Content Security Policy violations

  @MOB-TL-02 @unit:src/features/tools/tools.test.tsx
  Scenario: A tool that does not load offers Reload
    When a tool page is not ready within 20 s
    Then the screen says "The tool didn't load." with Reload
    And a WebView the system closed says "The tool was closed to free memory."

  @MOB-TL-02 @unit:src/features/tools/tools.test.tsx
  Scenario: A hidden tool reads nothing
    Given a tool is hidden behind another screen
    Then no request reaches the server for it
    And identical requests that waited become one call when it is in front again

  @MOB-TL-03 @MOB-NFR-SEC-06 @unit:src/dom/gateway/tools.test.ts
  Scenario Outline: What a tool page may not reach
    When a tool page asks for <route>
    Then the gateway <answers> and nothing reaches the server

    Examples:
      | route                                     | answers                                   |
      | a Remote MCP, OAuth or discovery route    | denies it                                 |
      | the analyzer toggle                       | refuses it with a JSON 403                |
      | /auth/logout                              | refuses it with a JSON 403                |
      | /api/v1/placeorder outside the held path  | refuses it                                |
      | a body over 200,000 characters            | refuses it unsent                         |

  @MOB-TL-04 @unit:src/features/tools/tools.test.tsx
  Scenario Outline: The simulation notice
    When the trader opens <tool>
    Then the notice under the header <shows>

    Examples:
      | tool                 | shows                                                                                                    |
      | Portfolio Backtester | reads "Historical simulation or projection. Past results do not guarantee future returns. Not investment advice." |
      | SIP Backtester       | reads the same notice                                                                                    |
      | Strategy Builder     | reads the same notice                                                                                    |
      | Max Pain             | is not there                                                                                             |

  @MOB-TL-04 @unit:src/features/tools/tools.test.tsx
  Scenario: Strategy Portfolio says where its strategies come from
    When the trader opens Strategy Portfolio
    Then it says "Strategies saved on the OpenAlgo web don't appear here. This list is kept on this phone and goes into Backup."

  @MOB-TL-05 @MOB-OT-07 @e2e:tools-strategy-basket.yaml @unit:src/features/tools/tools.test.tsx @unit:src/dom/gateway/heldWrites.test.ts
  Scenario: Strategy Builder's Execute goes through the basket review
    Given the server is in ANALYZE mode
    When the trader adds a Short Straddle in Strategy Builder and taps Execute (2)
    Then the native basket review shows 2 legs with the ANALYZE plate and the legging warning
    When the trader confirms
    Then it reads "Sandbox · 2 of 2 legs placed"

  @MOB-TL-05 @unit:src/dom/gateway/heldWrites.test.ts @unit:src/features/tools/tools.test.tsx
  Scenario: A tool's order is held for a native review
    When a tool page sends a placeorder
    Then the gateway holds it and a native sheet shows the order with the mode plate
    And confirm reads the mode again and sends once
    And a smart order, a split or an options multi-order is answered 501 and never sent

  @MOB-TL-05 @unit:src/features/tools/tools.test.tsx
  Scenario: Leaving with a held order never sends it
    Given a tool's order waits on its review
    When the trader leaves the tool
    Then the page is told the order was cancelled and nothing is sent

  @MOB-TL-06 @unit:src/dom/tools/plotlyPinch.test.ts @unit:src/dom/tools/zoomKeep.test.ts
  Scenario: Tool charts zoom and keep their zoom
    When the trader pinches a tool chart with two fingers
    Then the x axis zooms around the fingers and the page does not zoom
    And the zoom stays while live prices redraw the chart
    And a double tap gives the whole range back

  @MOB-TL-06 @unit:src/features/tools/tools.test.tsx @unit:src/dom/tools/volSurfacePlot.test.ts
  Scenario: Vol Surface opens as a map on a phone
    When the trader opens Vol Surface
    Then it opens as a heatmap
    And the Map | 3D switch in the header is remembered on the device

  @MOB-TL-07 @e2e:tools-polling.yaml
  Scenario: A tool in polling mode
    Given the profile is in polling mode
    When the trader opens Strategy Builder
    Then the page gets no live ticks and at least two polls within 40 s
