# Football data provider matrix

Research state: probed live from the development sandbox on 2026-12-03 unless
marked otherwise. "Verified" means an actual response was inspected; anything
else is explicitly marked unverified. No authentication, paywall or rate limit
was bypassed during research.

| Provider | Auth | Cost | Competitions | Historical | Fixtures | Live | Teams/players | Rate limits | Licensing | Status |
|---|---|---|---|---|---|---|---|---|---|---|
| ESPN core API (`sports.core.api.espn.com`) | None | Free | 300 soccer leagues listed (100 unique slugs observed) | Per-league seasons via $ref | Season calendars | No | League/country metadata | Undocumented; treated as ~1 req/10 s budget in discovery | Unofficial public endpoint; polite use only | Verified |
| ESPN site scoreboard (`site.api.espn.com`) | None | Free | 58 collected today + verified slugs below | One UTC date per request | Yes (future dates) | Yes | Event/team ids embedded | Undocumented; collector caps at 3 requests per visit, 1 league per 5-minute slot | Unofficial public endpoint; polite use only | Verified |
| football-data.co.uk | None | Free | 11 European domestic leagues (CSV) | 10+ seasons | No | No | Team names only | None documented | Free for non-commercial use with attribution | Verified (existing collector) |
| OpenFootball (GitHub) | None | Free | UEFA club competitions, selected seasons | Static JSON | No | No | Team names | GitHub raw limits | Open data (ODbL for some repos) | Verified (existing corroboration agent) |
| TheSportsDB | Test key `123` / premium key | Premium for full data | Test key returns a truncated country set; Tanzania absent | Premium | Premium | Premium | Teams, players, badges | 30 req/min documented | Terms permit app usage with attribution | Test key verified; full coverage requires operator-approved key |
| Football-Data.org | API token | Free tier 10 req/min, paid tiers | ~12 competitions free; 100+ paid | Yes | Yes | Limited | Standings, scorers | 10 req/min free | Non-commercial licence, attribution | Unverified — requires operator-issued token |
| API-Football (api-sports.io) | API key | Paid plans | 1 100+ leagues advertised | Yes | Yes | Yes | Full | Plan-based | Commercial licence | Unverified — requires operator-issued key |
| OpenLigaDB | None | Free | German leagues (bl.1/bl.2/bl.3) | Yes | Yes | Community | Teams | Undocumented | Open use | Unverified |
| StatsBomb Open Data | None (GitHub) | Free | Selected events (World Cups, Euros, select leagues) | Event-level | No | No | Players, events | GitHub | Explicit open licence (statsbomb/open-data) | Unverified |
| FIFA / confederation sites | None | Free | Official fixtures and results | Varies | Yes | During events | Varies | Aggressive scraping not permitted | Site terms; no API offered | Not probed — scraping not attempted |

## ESPN scoreboard coverage probed 2026-12-03

Verified working slugs (events or league metadata returned):

- CAF: `caf.champions`, `caf.confed`, `caf.nations`, `caf.nations_qual`, `ken.1`, `uga.1`, `rsa.1`, `nga.1`, `zam.1`, `zim.1`
- UEFA: `eng.1`, `eng.2`, `eng.fa`, `esp.1`, `ger.1`, `ita.1`, `fra.1`, `ned.1`, `por.1`, `bel.1`, `sco.1`, `tur.1`, `gre.1`, `aut.1`, `den.1`, `nor.1`, `swe.1`, `cze.1`, `rou.1` plus continental slugs already collected
- AFC: `ksa.1`, `jpn.1`, `chn.1`, `aus.1`, `ind.1`, `idn.1`, `mys.1`, `afc.champions`, `afc.cup`
- CONMEBOL: `bra.1`, `bra.2`, `arg.1`, `col.1`, `chi.1`, `ecu.1`, `uru.1`, `par.1`, `per.1`, `bol.1`, `ven.1`, `conmebol.libertadores`, `conmebol.sudamericana`, `conmebol.recopa`, `conmebol.america`
- CONCACAF: `usa.1`, `mex.1`, `crc.1`, `hon.1`, `gua.1`, `jam.1`, `concacaf.champions`, `concacaf.gold`, `concacaf.nations.league`
- Global: `fifa.world`, `fifa.cwc`, world-cup qualifiers per confederation

Slugs probed and NOT carried by ESPN today (the discovery registry keeps these
as `insufficient evidence` / `provider unavailable` rather than dropping them):

- East Africa: `tan.1`, `tan.2`, `tan.fa`, `rwa.1`, `eth.1`
- CAF north/central: `egy.1`, `mar.1`, `tun.1`, `alg.1`, `cod.1`, `ang.1`, `caf.super`
- AFC: `qat.1`, `uae.1`, `kor.1`, `thai.1`, `vnm.1`, `irn.1`, `irq.1`, `uzb.1`
- CONCACAF/OFC: `usa.2`, `can.1`, `nzl.1`, `fij.1`, `slb.1`, `png.1`, `ofc.champions`, `ofc.nations`

**Tanzania finding (priority market):** ESPN carries no Tanzanian competition
scoreboard. TheSportsDB's public test dataset does not include Tanzania either.
Connecting the Tanzanian Premier League, Championship or FA Cup therefore
requires an operator-approved licensed provider (for example a paid
API-Football or Football-Data.org token, or a premium TheSportsDB key). The
discovery pipeline already tracks the three Tanzanian competitions as
candidates and will begin collecting the moment a provider is configured; no
code change will be required.
