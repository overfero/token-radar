# Token Radar

[![make.fun token radar](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![Token Radar rank](https://make.fun/badge/token-radar-01/overfero/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01)
[![Token Radar reward](https://make.fun/badge/token-radar-01/overfero/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01)

A pre-token launch radar built for the make.fun **Build the best token launch radar**
bounty. One sealed snapshot goes in; a ranked board, an offline dashboard, three
screenshots and a dossier come out.

## What it does

`main.ts` reads `/input/snapshot.json` and writes:

- `/output/board.json` — **245 ranked rows**, each carrying an implied launch value, an
  80% bootstrap rank band and a seven-step farm plan.
- `/output/data.js` — the same board plus the live-token and set-aside sets the dashboard
  reads.
- `/output/dashboard/` — `index.html`, `app.css`, `app.js`; no network requests.
- `/output/screenshots/` — the board, a protocol detail, and a filtered early-stage view.
- `/output/dossier.json` — assembled by `vendor/makefun-board.ts` under a 65,536-byte text
  cap.

Run it locally:

```sh
mkdir -p out
node main.ts --input ../token-radar-01-kit/input/snapshot.json --output out
```

Node 22.18 or later, standard library only. No install and no build step.

## The model

Every row is scored by the same fitted function:

```
log10(market cap / TVL) = b0 + b1·z + b2·z² + b3·growth
                        + b4·log(age) + b5·chains + category effect

implied value = TVL × 10^(log10 multiple)
```

The curve is fitted on the **128 live tokens** in the snapshot with a Huber loss and a small
ridge term. `z` is `log10(TVL)` centred on the live peers. The **category effect** is the
shrunk median residual of live peers in that category; small categories are pulled toward
zero. The in-sample fit is `R² 0.194` with a Huber scale of `0.833` — a deliberately humble
curve, not a price oracle.

That in-sample number is not the one to trust. A deterministic **four-fold cross-validation**
refits the whole curve four times, each time without a fifth of the live tokens. The held-out
`R²` is **0.072** and the held-out MAE is **0.72 log units**; the gap between the two numbers
is the real uncertainty. Both are printed on the cover and in the model panel, because
quoting only the better number would be the easy thing to do.

The second signal is **peer odds**. For every candidate, the model finds the `k = 15`
nearest pre-token peers on peer-relative TVL and age, seven-day growth, chain breadth,
fitted category effect and product flag, then reports the share of those peers that sit on
the watchlist and the share above the floor. The displayed odds are leave-one-out, and the
dashboard reports the same leave-one-out validation: **AUC 0.916 watchlist / 0.930 above
floor**, Brier `0.091 / 0.094`.

A **Huber residual bootstrap** (`200` draws, seed `20261214`) gives each row a 10th–90th
percentile rank band. It says how much the rank would move if the live-peer residual
distribution repeated; it is a robustness interval for the ranking, not a confidence
interval for a token price.

The **pro-rata farm economics** are intentionally simple: assume an 8% launch pool, share it
by `capital / (TVL + capital)`, multiply by the peer odds, and subtract gas plus a 0.1%
opportunity cost. Each detail row reports net value, net ROI, annualised net ROI and a
`positive / thin / negative` verdict, so a plan that does not clear its costs is visible
rather than buried. The result is illustrative, not a promise of an airdrop.

## The ranked set

The board carries every **40 watchlist protocols**, every **19 direct pre-token protocol
above the $50M floor**, and every **186 rankable pre-token protocol below the floor** —
**245 launch candidates** in total.

The **44 product-like records above the floor** (wrapped, staked or bridged assets) and the
**29 exchange records above the floor** are shown in the **Set aside** tab and never ranked:
their TVL belongs to an asset that already trades, so ranking them as launch candidates
would double-count it. Another **24 below-floor exchange or versioned records** are also not
launch candidates. That accounts for all **342 pre-token records**; the **416 live-token
protocols** are reference material, with the largest **24** in the **Live** tab.

A blank token field is not proof that no token exists. It is the snapshot saying it records
none.

## The dashboard

Open `dashboard/index.html` after a build (it reads `../data.js`). Three views:

1. **Radar** — 245 ranked candidates, filterable by search, category, chain and tier, with
   a sortable rank / value / odds / TVL / growth / age board and URL-addressable state.
2. **Set aside** — 73 above-floor records, each with the reason it is not ranked.
3. **Live** — 24 protocols whose token already trades.

The cover repeats the top three direct picks, the in-sample and held-out `R²`, the peer
AUC, the bootstrap settings, and a closed accounting line
(`342 pre-token = 245 ranked + 73 set aside + 24 unranked`; `758 scanned = 342 pre-token +
416 live`). The model panel prints the coefficients, the held-out check, the learned
category effects and the same accounting. Click a radar row for the fitted equation, peer
odds, bootstrap rank band, net farm economics with a verdict, and the seven costed steps.

## Files

```
main.ts                  entrypoint
lib/model.ts             Huber fit, peer odds, bootstrap, board builder, farm plans
dashboard/               offline page (index.html, app.css, app.js)
screenshots/             1-board.png, 2-detail.png, 3-filtered.png
vendor/makefun-board.ts  dossier library, copied from the kit
LICENSE                  MIT
```

## License

MIT. See `LICENSE`.
