// Auto-generated Warframe Knowledge Center guide content.
// Drafted grounded in r/Warframe research (reddit API) + the subreddit wiki FAQ,
// then adversarially fact-checked for evergreen accuracy. Embedded video ids were
// verified live via YouTube oEmbed. Edit freely — this is the single source for
// the /guides/platinum page (rendered by <GuideArticle>).
import type { Guide } from './types'

const guide: Guide = {
  "slug": "platinum",
  "eyebrow": "Knowledge Center · Platinum",
  "title": "How to Make Platinum (Free-to-Play)",
  "lede": "Earn platinum by selling eligible items to other players. Learn the trading requirements, how to price unbuilt Prime sets and spare mods, and how to check an offer before accepting.",
  "category": "farming",
  "readMins": 11,
  "stats": [
    {
      "num": "MR 2",
      "label": "Unlocks trading",
      "tone": "good"
    },
    {
      "num": "MR",
      "label": "Daily trade allowance basis",
      "tone": "alt"
    },
    {
      "num": "$0",
      "label": "Needed to start earning plat",
      "tone": "good"
    },
    {
      "num": "6",
      "label": "Slots per side in one trade",
      "tone": "gold"
    }
  ],
  "sections": [
    {
      "id": "free-plat-basics",
      "title": "You Never Have to Pay for Platinum",
      "blocks": [
        {
          "type": "p",
          "text": "You can earn **platinum without buying it** by trading eligible items to other players. Prime blueprints, weapon components and many mods are examples; not every farmed item can be sold. Check eligibility in the trade window before planning a farm."
        },
        {
          "type": "info",
          "title": "The one catch",
          "text": "Starter and promotional platinum cannot be traded. Purchased platinum can circulate through player trades, so selling an eligible item is a way to earn tradeable plat. A player giveaway using tradeable platinum is different from promotional currency credited by Digital Extremes."
        },
        {
          "type": "p",
          "text": "This guide covers the whole loop: what sells, how trading actually works, the Mastery and tax rules, beginner-safe first sells, and how not to get scammed. Price everything against the live market as you go with the [market screener](/screener), [price movers](/movers), and [live order feed](/live)."
        }
      ]
    },
    {
      "id": "trading-rules",
      "title": "The Trading Rules (MR, Limits & Tax)",
      "blocks": [
        {
          "type": "p",
          "text": "Check these requirements before contacting a buyer. For PC and Cross Platform Save accounts, enable [TennoGuard 2FA](https://www.warframe.com/en/2fa-faq) through Account Management."
        },
        {
          "type": "kv",
          "kv": [
            {
              "k": "Unlock requirement",
              "v": "Mastery Rank 2 or higher, plus the applicable account authentication requirements"
            },
            {
              "k": "Daily trade limit",
              "v": "Based on Mastery Rank; Founders receive two additional daily trades. Check your remaining allowance in-game."
            },
            {
              "k": "What counts as a trade",
              "v": "Up to six slots per side in one transaction; a platinum offer occupies one slot"
            },
            {
              "k": "Trade tax",
              "v": "Credits, paid by BOTH players, scaled by item rarity"
            },
            {
              "k": "Where you trade",
              "v": "Your clan Dojo's Trading Post, or Maroo's Bazaar (a Mars relay)"
            }
          ]
        },
        {
          "type": "p",
          "text": "Both players need credits for the tax on the items they receive; a clan can add its own tax. Check the displayed amount before confirming. Keep a buffer with the [credits guide](/guides/credits), especially for costly mod trades such as [rivens](/guides/riven)."
        },
        {
          "type": "tip",
          "title": "No clan? No problem",
          "text": "You can use another player's Dojo Trading Post without joining their clan, or trade at **Maroo's Bazaar**. At the Bazaar, use Gear → Set up shop or approach an existing shop. Creating your own Dojo requires construction and resources; it is not necessary for your first trade."
        },
        {
          "type": "info",
          "title": "Trading across platforms",
          "text": "Enable Cross Platform Play for cross-platform trades. **Platinum cannot be traded between Nintendo Switch and other platforms**. Check the [official Cross Platform guide](https://www.warframe.com/en/crossprogression) for account requirements before arranging a trade."
        }
      ]
    },
    {
      "id": "how-to-sell",
      "title": "How Selling Actually Works: warframe.market + Trade Chat",
      "blocks": [
        {
          "type": "p",
          "text": "Two channels handle almost all player trading. **warframe.market** is a free community site (not made by DE) where players post buy and sell orders — it's the de-facto price book for the whole game, listed in our [community tools directory](/tools). In-game **Trade Chat** is the regional channel where people post `WTS` (want to sell) and `WTB` (want to buy) listings in real time."
        },
        {
          "type": "steps",
          "steps": [
            {
              "h": "Look up the price",
              "p": "Search your item on warframe.market and sort by price. Ignore the single lowball outlier — the cluster of the cheapest *online* sellers is the real market price. Cross-check the trend on the [screener](/screener) and [movers](/movers)."
            },
            {
              "h": "Post or answer an order",
              "p": "List your item as a sell order, or scan existing buy orders and pick a buyer. The site generates a ready-to-paste in-game whisper for you."
            },
            {
              "h": "Whisper in-game",
              "p": "Send the PM — 'online in game' users respond fastest, so filter for them. In Trade Chat, post a concise 'WTS [Item] 20p' and wait for replies."
            },
            {
              "h": "Invite and meet",
              "p": "Invite them to your Dojo or Maroo's Bazaar (or accept their invite), then walk to the Trading Post to open the trade."
            },
            {
              "h": "Confirm carefully",
              "p": "Both sides drop items and plat into the same window, then BOTH confirm. Re-read the exact item and plat amount before you accept — if anything changed, back out. Done right, plat lands instantly."
            }
          ]
        },
        {
          "type": "info",
          "text": "Selling at the right hour matters — buyers are thickest during your region's evening peak. The [best-time-to-trade tool](/timing) shows the hours a specific item actually moves."
        }
      ]
    },
    {
      "id": "what-sells",
      "title": "What Actually Sells (and For How Much)",
      "blocks": [
        {
          "type": "p",
          "text": "Start with eligible items you already own, then compare demand before spending time farming more. A Prime set means a complete bundle of **unbuilt blueprints and components**, not a crafted Warframe or weapon. Compare the bundle against separate sales with the [set vs parts calculator](/comparison)."
        },
        {
          "type": "table",
          "table": {
            "columns": [
              "What",
              "Where it comes from",
              "Rough value",
              "Notes"
            ],
            "rows": [
              [
                "Prime parts",
                "Cracking Void Relics",
                "~5 to 100+ plat each",
                "Check current demand; vaulting does not guarantee a higher price"
              ],
              [
                "Prime sets",
                "Collecting all required unbuilt blueprints and components",
                "Compare current bundle and part prices",
                "Buyers pay for the convenience of one purchase"
              ],
              [
                "Rare mods",
                "Nightmare, Corrupted (Vaults), events, Baro's Primed mods",
                "~10 to 100s plat",
                "Low bulk, high value per trade slot"
              ],
              [
                "Riven mods",
                "Sorties, Duviri's Circuit, Riven Slivers",
                "20 to 1000s plat",
                "Highest ceiling in the game, but pure gambling"
              ],
              [
                "Arcanes",
                "Check the specific arcane in the [arcanes guide](/guides/arcanes)",
                "~5 to 100s plat",
                "Steady demand; meta picks spike"
              ],
              [
                "Ayatan sculptures & stars",
                "Ayatan hunts, sorties, bounties",
                "A few to dozens of plat",
                "Buyers want them for Endo"
              ],
              [
                "Converted adversaries",
                "Kuva Liches / Sisters of Parvos",
                "Varies widely",
                "Advanced: check eligibility and Dojo requirements before arranging a transfer"
              ]
            ],
            "note": "Illustrative ranges, not current quotes or guaranteed income. Compare current orders and recent sales for the exact item and rank; listing an item does not guarantee a buyer."
          }
        },
        {
          "type": "tip",
          "text": "Ducats and platinum serve different purposes. Use the [ducat calculator](/ducats) to weigh a player sale against converting eligible Prime items at a Relay kiosk for Baro purchases. Ducats are not platinum income. Use [relic value: crack or sell](/relics-value) to compare opening a relic with selling it."
        }
      ]
    },
    {
      "id": "first-100",
      "title": "Your First 100 Plat (Beginner-Safe)",
      "blocks": [
        {
          "type": "p",
          "text": "Start with spare items and small trades. Reaching 100 plat depends on your drops, available play time, prices and finding buyers; it is a goal, not a promised payout."
        },
        {
          "type": "steps",
          "ordered": true,
          "steps": [
            {
              "h": "Farm and crack Void Relics",
              "p": "Run Void Fissure missions to open relics — each can drop a prime part worth plat. Start with the [relics guide](/guides/relics) and [which relics pay best per run](/relic-farming)."
            },
            {
              "h": "Sell the prime parts you don't need",
              "p": "Look each part up on warframe.market. Even common parts fetch a few plat; a desirable one can be 20–50p. Let [crack or sell](/relics-value) settle the close calls."
            },
            {
              "h": "Dump duplicate & rare mods",
              "p": "You'll pick up mods you already own. Rare, Nightmare, and Corrupted dupes sell; common mods are better dissolved into Endo. Never sell a mod before checking its market price."
            },
            {
              "h": "Save prime junk for Baro",
              "p": "Set aside low-plat prime parts to sell for [Baro Ki'Teer's ducats](/ducats) instead of clogging your limited trade slots."
            },
            {
              "h": "Reinvest in slots, not cosmetics",
              "p": "Spend your first plat on Warframe and weapon **slots** and the occasional **Orokin Reactor/Catalyst** — the highest-value F2P purchases. Cosmetics can wait."
            }
          ]
        },
        {
          "type": "warn",
          "text": "Before you sell anything unfamiliar, look it up. New players have handed over items worth hundreds of plat for a fraction of their value — see the scam section below."
        }
      ]
    },
    {
      "id": "relic-engine",
      "title": "The Prime & Relic Loop",
      "blocks": [
        {
          "type": "p",
          "text": "Void Fissures are a repeatable source of Prime items, but the reward is random. Some relic rewards are Forma blueprints rather than tradeable Prime parts. Use expected value as a comparison over many runs, not as a promise for your next relic."
        },
        {
          "type": "list",
          "items": [
            "**Farm, then refine** relics with Void Traces to boost the odds of the valuable drop — full walkthrough in the [relics guide](/guides/relics).",
            "**Crack in a squad**: in a four-player fissure everyone opens a relic and you all choose from the four rewards on the table — run the *same* relic as your squadmates to stack the odds of the specific part you want.",
            "**Compare a bundle with separate sales**: keep the parts unbuilt and check the [set vs parts calculator](/comparison); a set premium is not guaranteed.",
            "**Understand vaulting**: existing relics can still be opened or traded after they leave mission drop tables. Compare available data on the [vaulted tracker](/vaulted) and [vault spikes](/vault-spikes), but do not assume missing vault status means an item is available or that prices must rise."
          ]
        },
        {
          "type": "tip",
          "text": "Prices swing hard around new **Prime Access** launches and **Prime Resurgence** unvaultings. The [movers](/movers) and [volatility](/volatility) pages surface what's heating up so you can sell into the spike instead of after it."
        }
      ]
    },
    {
      "id": "big-ticket",
      "title": "Rivens, Arcanes & Big-Ticket Items",
      "blocks": [
        {
          "type": "p",
          "text": "Once you're comfortable, the high end is where plat really accumulates. **[Riven mods](/guides/riven)** are randomized weapon mods with the biggest ceiling in the game — a god-roll for a popular weapon can sell for thousands of plat. They're also the purest gamble: rolling them burns [kuva](/guides/kuva), and most rolls are junk. Always price one with the [riven value estimator](/riven-value) before you sell or reroll."
        },
        {
          "type": "p",
          "text": "For **Arcanes**, check the specific item's source and trade eligibility in the [arcanes guide](/guides/arcanes). Ayatan sculptures and stars can be useful to players seeking [Endo](/endo). Converted adversary trading is a separate advanced system; do not list a built Kuva or Tenet weapon as an ordinary tradeable weapon."
        },
        {
          "type": "warn",
          "text": "Rivens are a casino. Never sink your whole bank into rolling one riven hoping for a jackpot — set a kuva budget, sell decent rolls rather than chasing perfection, and treat any big win as a bonus. The [riven guide](/guides/riven) covers grading rolls properly."
        }
      ]
    },
    {
      "id": "pricing-timing",
      "title": "Price It Right, Sell It Fast",
      "blocks": [
        {
          "type": "p",
          "text": "Compare online orders for the exact item and rank, then check recent completed-sale statistics where available. A lower asking price may attract buyers, but no price guarantees a quick sale. Decide whether waiting for a better offer is worth your time."
        },
        {
          "type": "list",
          "items": [
            "**Read live, not stale.** Prices move daily — check the [screener](/screener), [movers](/movers), and [live order feed](/live) right before you list.",
            "**Sell into demand.** Vaulted-prime spikes, new meta frames, and fresh Prime Access all pump prices — the [vault-spikes](/vault-spikes) and [volatility](/volatility) pages flag them.",
            "**Time your listing.** Post during your region's evening peak; the [timing tool](/timing) shows an item's active hours.",
            "**Flip spreads.** Buy underpriced, sell at market — the [flip finder](/flip) surfaces the widest buy/sell gaps."
          ]
        },
        {
          "type": "tip",
          "text": "Track what you're holding and set price alerts with the [portfolio & watchlist](/portfolio) so you sell near the top instead of guessing."
        }
      ]
    },
    {
      "id": "scams",
      "title": "Don't Get Scammed",
      "blocks": [
        {
          "type": "p",
          "text": "Warframe trading is safe *by design* — the trade window shows exactly what each side is offering and both must confirm — but new players still lose valuable items to social tricks, not bugs. The classic con: someone offers a lowball on an item you don't know the value of."
        },
        {
          "type": "list",
          "items": [
            "**Look up every item's price first.** Compare the exact item and rank against multiple current offers before accepting a trade. An unfamiliar item deserves a price check, not an instant sale.",
            "**Never do 'trust trades.'** Anyone asking you to hand over items first and 'trust' them to pay after is scamming you. All items and plat go into the **same** trade window, at the same time.",
            "**Read the final confirm screen.** Scammers swap the offer at the last second — fewer plat, or a different item. Re-read the exact item and amount before the second confirmation.",
            "**Ignore 'middlemen' and off-platform deals.** Real-money sales, account trades, and third-party 'middlemen' are against the rules and a common scam vector."
          ]
        },
        {
          "type": "warn",
          "text": "DE support can sometimes reverse an accidental **purchase**, but they generally will **not** reverse a bad player-to-player trade. The trade window is your only protection — use it carefully."
        }
      ]
    },
    {
      "id": "realistic-expectations",
      "title": "Realistic Plat/Hour & What to Spend It On",
      "blocks": [
        {
          "type": "p",
          "text": "Measure completed sales against all the time spent farming, listing and trading. Asking prices alone do not establish an hourly return."
        },
        {
          "type": "table",
          "table": {
            "columns": [
              "Method",
              "Effort / skill",
              "What limits the return"
            ],
            "rows": [
              [
                "Relic cracking → sell parts",
                "Low, beginner-friendly",
                "Random rewards and time to find a buyer"
              ],
              [
                "Prime set flipping",
                "Medium — know prices, buy low",
                "Capital tied up in unsold sets; spreads can shrink"
              ],
              [
                "Riven rolling & selling",
                "High risk, high skill",
                "Kuva spent on rolls that may not find a buyer"
              ],
              [
                "Arcane / lich selling",
                "Medium–high, needs progression",
                "Progression, eligibility and demand for the exact item"
              ]
            ],
            "note": "Compare methods using your own completed sales; none has a fixed hourly payout."
          }
        },
        {
          "type": "p",
          "text": "Consider inventory slots when space blocks your progress, then compare other purchases with available in-game rewards. Keep a reserve instead of spending every sale immediately. Manage your holdings in the [portfolio](/portfolio)."
        }
      ]
    }
  ],
  "faqs": [
    {
      "q": "How do you make platinum in Warframe without spending money?",
      "a": "Sell eligible spare items to other players. Compare current prices, confirm trade requirements, then arrange the exchange through the in-game trade interface. The [relic farming guide](/relic-farming) helps you choose where to begin; earnings depend on rewards and buyers."
    },
    {
      "q": "What Mastery Rank do you need to trade in Warframe?",
      "a": "You need **Mastery Rank 2 or higher**. PC and Cross Platform Save accounts also require TennoGuard 2FA. One transaction has **six slots per side**, and a platinum offer uses one slot. Check your remaining daily allowance in-game."
    },
    {
      "q": "Is the free starter platinum tradeable?",
      "a": "No. Starter and promotional platinum is not tradeable. Eligible platinum earned through player trades can be traded onward; this differs from promotional currency credited to an account."
    },
    {
      "q": "What sells for the most platinum?",
      "a": "[Riven mods](/riven-value) have the highest ceiling — a god-roll can be thousands of plat — followed by rare arcanes, vaulted prime sets, and rare mods. For reliable income, though, ordinary [prime parts from relics](/relics-value) are the steadiest earner. Low-value prime parts are often worth more sold to Baro for [ducats](/ducats)."
    },
    {
      "q": "Do you need a clan to trade in Warframe?",
      "a": "No. Use another player's Dojo Trading Post or **Maroo's Bazaar**. You do not need to build a personal Dojo to begin trading."
    },
    {
      "q": "How do I avoid getting scammed while trading?",
      "a": "Always look up an item's price on warframe.market before selling, never agree to 'trust trades' where you hand items over first, and re-read the trade confirmation screen for last-second swaps. The trade window requires both sides to confirm, so nothing leaves your inventory without your OK — and DE usually won't reverse a bad player trade."
    },
    {
      "q": "How much platinum can you make per hour in Warframe?",
      "a": "There is no fixed platinum-per-hour rate. Rewards, prices, waiting for buyers and trade limits all affect your result. Track completed sales and total time, including listing and trading, before judging a farming method."
    }
  ],
  "videos": [
    {
      "id": "-voGeqWi_BU",
      "title": "How to Trade in Warframe | Beginner’s Guide to Trading and Earning Platinum",
      "channel": "Tipsy"
    },
    {
      "id": "iQfSqj85HYY",
      "title": "Warframe | How To Earn Platinum For Free | Warframe Trading Guide",
      "channel": "Pupsker"
    },
    {
      "id": "Fz8heDuOUkY",
      "title": "Infinite Platinum Farming Theorem | Warframe 2025 COMPLETE Platinum Farming & Trading Guide",
      "channel": "turbomonk"
    },
    {
      "id": "fChLZ8Rh5bQ",
      "title": "How I TRADE to earn PLATINUM in WARFRAME",
      "channel": "Coffee Barbarian"
    }
  ],
  "sources": [
    {
      "label": "Warframe Support — Trading FAQ & Safe Trading Tips",
      "href": "https://support.warframe.com/hc/en-us/articles/37999066923533-Trading-FAQ-Safe-Trading-Tips"
    },
    {
      "label": "Warframe — TennoGuard 2FA FAQ",
      "href": "https://www.warframe.com/en/2fa-faq"
    },
    {
      "label": "Warframe — Cross Platform Guide",
      "href": "https://www.warframe.com/en/crossprogression"
    },
    {
      "label": "Warframe — Relic Hunting 101",
      "href": "https://www.warframe.com/en/news/reliktjagd-fur-anfanger"
    },
    {
      "label": "r/Warframe — Finally reached 10k plat as a F2P player",
      "href": "https://reddit.com/r/Warframe/comments/1tqyo3m/finally_reached_10k_plat_as_a_f2p_player/"
    },
    {
      "label": "r/Warframe — Got scammed out of a Legendary Core as a new player",
      "href": "https://reddit.com/r/Warframe/comments/1sonq6u/got_scammed_out_of_a_legendary_core_as_a_new/"
    },
    {
      "label": "r/Warframe — Platinum farms ranked by how insane the people doing them are",
      "href": "https://reddit.com/r/Warframe/comments/1f77ohc/platinum_farms_ranked_by_how_insane_the_people/"
    },
    {
      "label": "Warframe Wiki — Trading",
      "href": "https://wiki.warframe.com/w/Trading"
    },
    {
      "label": "Warframe community forums — Warframe, Trading, and You! (six trade slots)",
      "href": "https://forums.warframe.com/topic/1216131-warframe-trading-and-you/"
    }
  ],
  "related": [
    {
      "label": "Relics & Void Traces",
      "to": "/guides/relics",
      "icon": "diamond-stone",
      "note": "Crack relics for the prime parts you'll sell"
    },
    {
      "label": "Riven Mods",
      "to": "/guides/riven",
      "icon": "dice-multiple",
      "note": "The highest-ceiling plat items in the game"
    },
    {
      "label": "Credits Farming",
      "to": "/guides/credits",
      "icon": "cash-multiple",
      "note": "You need credits to pay trade tax"
    },
    {
      "label": "Relic Value: Crack or Sell",
      "to": "/relics-value",
      "icon": "calculator-variant",
      "note": "Expected plat per relic before you open it"
    },
    {
      "label": "Set vs Parts Calculator",
      "to": "/comparison",
      "icon": "scale-balance",
      "note": "Compare an unbuilt set bundle with separate part sales"
    },
    {
      "label": "Community FAQ",
      "to": "/faq",
      "icon": "help-circle",
      "note": "Quick answers to common Tenno questions"
    }
  ],
  "updated": "2026-12-02"
}

export default guide
