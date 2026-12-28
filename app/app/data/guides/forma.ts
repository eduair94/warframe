// Reviewed against official announcements, patch notes and drop tables.
// Rendered by the shared <GuideArticle> component.
import type { Guide } from './types'

const guide: Guide = {
  slug: 'forma',
  eyebrow: 'Knowledge Center · Forma Sources',
  title: 'How to Farm Forma: Relics, Crafting & Free Rewards',
  lede: 'Compare repeatable Forma farming with dated login gifts and holiday alerts. Check whether a reward is built Forma or a blueprint before planning your next upgrade.',
  category: 'farming',
  readMins: 9,
  updated: '2026-12-28',
  stats: [
    { num: '1', label: 'reward selection per player per opened relic', tone: 'good' },
    { num: '2×', label: 'blueprints in an Uncommon Forma reward', tone: 'alt' },
    { num: '23 h', label: 'Foundry build time for standard Forma', tone: 'gold' },
    { num: '2', label: 'built Forma in the Hotfix 44.1.3 login gift' },
  ],
  sections: [
    {
      id: 'why-zero',
      title: 'Why can you open relics and get no Forma?',
      blocks: [
        { type: 'p', text: 'A Forma reward is random. Several unsuccessful openings can happen even when you choose a suitable relic and squad. Check the actual reward list: **not every relic contains Forma**, and a blueprint is not the same as a built Forma.' },
        { type: 'list', items: [
          '**Check the slot and quantity.** Forma Blueprints appear in Common and Uncommon relic reward slots. Uncommon Forma rewards give two blueprints, following [Update 36.1](https://www.warframe.com/en/patch-notes/pc/36-1-0). Read the quantity on the particular relic you are opening.',
          '**Match refinement to the slot.** Intact favors a Common reward; refining increases the chance of an Uncommon reward. Check the reward slot before spending Void Traces.',
          '**Use a squad when you want more choices.** Eligible players can choose from the rewards revealed by teammates. Those extra rolls help only when a teammate opens a relic with a reward you want; public matchmaking cannot guarantee Forma.',
        ] },
        { type: 'info', title: 'A practical starting point', text: 'Use the [Forma relic finder](/forma-relics) to find a suitable relic and its farming locations. Keep a Common-slot Forma relic Intact, join a fissure you can finish reliably, and start crafting when you have a blueprint.' },
      ],
    },
    {
      id: 'holiday-alerts-2026',
      title: 'Holiday Forma alert: December 26 to January 3',
      blocks: [
        { type: 'p', text: 'The [official holiday announcement](https://www.warframe.com/en/news/warframe-over-the-holidays) lists **built Forma** among the Origin System Gift of the Lotus rewards from **December 26, 2026 at 11 a.m. ET until January 3, 2027 at 11 a.m. ET (16:00 UTC)**. Complete the corresponding alert during that window; this is an alert reward, not an automatic login gift.' },
        { type: 'warn', title: 'The Umbra Forma window has closed', text: 'The first holiday wave offered **built Umbra Forma** and ended on **December 26 at 11 a.m. ET**. The second wave lists standard built Forma instead. Do not confuse the two variants or plan around the expired first wave.' },
        { type: 'tip', text: 'Check Navigation for the available alert and its requirements. After the stated deadline, use the [Forma relic finder](/forma-relics) and the crafting methods below for a repeatable supply.' },
      ],
    },
    {
      id: 'arsenal-retuning',
      title: 'Hotfix 44.1.3: two free built Forma',
      blocks: [
        { type: 'p', text: '**Log in after Hotfix 44.1.3 to receive 2 built Forma and 100,000 Kuva.** The [Arsenal Retuning inbox](https://www.warframe.com/en/patch-notes/pc/44-1-3) is available to all players until **December 31, 2026 at 11:59 p.m. ET**. Check your inbox after logging in; this is a one-time reward.' },
        { type: 'info', text: 'This gift is separate from the earlier Banshee login reward below. Receiving Banshee does not exclude you from the Hotfix 44.1.3 gift. The released patch notes specify **2 built Forma**, superseding the earlier developer workshop announcement of one.' },
      ],
    },
    {
      id: 'free-forma-2026',
      title: 'Earlier Banshee reward: remaining Forma eligibility',
      blocks: [
        { type: 'p', text: 'The **free Banshee giveaway ended on October 7, 2026 at 11:59 p.m. ET**. Its original [Update 44](https://www.warframe.com/en/patch-notes/pc/44-0-0) login window began on September 23 at 11:30 a.m. ET and included one built Forma. That Banshee window is closed; the remaining Forma claim has a later deadline.' },
        { type: 'p', text: '**You can still claim the one built Forma until December 31, 2026 if you did not receive the Banshee inbox.** Log into Warframe and check your inbox and inventory. The official Update 44 notes explicitly retain this Forma-only claim after Banshee expires. This earlier reward cannot be claimed twice; the separate Hotfix 44.1.3 gift remains available to all players.' },
        { type: 'tip', text: 'A built Forma is ready to use. You do not need a blueprint, crafting resources or a Foundry wait for this reward. For a repeatable supply, continue with the relic and crafting methods below.' },
      ],
    },
    {
      id: 'plague-star-2026',
      title: 'Plague Star 2026 has ended: event reference',
      blocks: [
        { type: 'p', text: '[Operation: Plague Star](https://www.warframe.com/en/news/operation-plague-star-2026) **ended on September 23, 2026 at 10 a.m. ET (14:00 UTC)**. Its bounty is no longer a current Forma farming route. The event details below are historical; use the login reward above or the relic and Foundry methods for your next Forma.' },
        { type: 'table', table: {
          columns: ['Tier', 'Requirements', 'Base Standing + completion bonus'],
          rows: [
            ['1', 'No prerequisites', '1025 + 25'],
            ['2', '1 Eidolon Phylaxis + 1 Infested Catalyst', '3200 + 75'],
            ['3', 'Tier 2 consumables + Steel Path eligibility', '3800 + 100'],
          ],
          note: 'Historical September 2026 bounty rewards. The completion bonus was separate from the base reward; these tiers are not an active farming recommendation.',
        } },
        { type: 'p', text: 'The announcement listed **built Umbra Forma**, three Sigils and the Two-Handed Nikana Maligna Skin among Nakak’s additions. It did not establish a post-event shop window or the next event date. Do not assume the bounty or those purchases remain available after the deadline.' },
      ],
    },
    {
      id: 'relic-method',
      title: 'How to farm Forma Blueprints from relics',
      blocks: [
        { type: 'steps', steps: [
          { h: 'Choose a relic and its refinement', p: 'Inspect its Forma reward slot first. Keep Common-slot relics Intact if Forma is your main target. For an Uncommon slot, weigh the improved chance against the Void Traces you could use for another reward. Vaulted relics already in your inventory can still be opened.' },
          { h: 'Open your relic and qualify for a reward', p: 'Select a matching Void Fissure and equip a relic. Collect **10 Reactant** before completing the mission or the reward interval. Bring your own relic and finish its opening requirements to choose from the squad’s revealed rewards.' },
          { h: 'Choose one reward, then repeat', p: 'Each eligible player chooses **one reward** from the revealed choices. If that reward is a two-blueprint Forma bundle, you receive two blueprints. You do not receive all four squad rewards, even if every relic reveals Forma.' },
          { h: 'Compare missions by completed openings', p: 'A quick Capture or Exterminate fissure can suit short sessions. Endless fissures let you open more relics without returning to the Orbiter; equip a fresh relic for each interval. Choose an available mission your squad clears reliably while collecting Reactant. Endless is not automatically faster.' },
        ] },
        { type: 'table', table: {
          columns: ['Refinement', 'One Common slot', 'One Uncommon slot', 'Void Traces'],
          rows: [
            ['Intact', '25.33%', '11%', '0'],
            ['Exceptional', '23.33%', '13%', '25'],
            ['Flawless', '20%', '17%', '50'],
            ['Radiant', '16.67%', '20%', '100'],
          ],
          note: 'Per-slot probabilities, not a squad guarantee. If a relic lists Forma in multiple slots, consider every listed Forma reward and its quantity.',
        } },
        { type: 'p', text: 'The [official PC drop tables](https://www.warframe.com/droptables) list individual relic rewards and probabilities. The [Forma relic finder](/forma-relics) helps locate farming nodes; check the in-game reward preview before consuming a relic. For refinement and fissure basics, see [Relics & Void Traces](/guides/relics).' },
      ],
    },
    {
      id: 'no-relics',
      title: 'Getting Forma without opening relics',
      blocks: [
        { type: 'p', text: 'Separate **built Forma** from **Forma Blueprints** when comparing rewards. Built Forma is ready to use; a blueprint still needs resources and Foundry time. Also check the exact variant: standard, Omni, Umbra and Stance Forma serve different purposes.' },
        { type: 'table', table: {
          columns: ['Route', 'What to check', 'When it helps'],
          rows: [
            ['In-game Market', 'The standard 3 Forma Bundle is listed at 35 Platinum; check the final price before purchase.', 'You need built Forma immediately and have budgeted the Platinum.'],
            ['Nightwave', 'Inspect the current reward track for a Forma Bundle and its actual rank.', 'You are already completing challenges; a past season’s reward rank may differ.'],
            ['Sorties and other reward pools', 'Read the current reward list and distinguish a random chance from a guaranteed reward.', 'You also want the other rewards. Do not plan a fixed number of runs around a lucky drop.'],
            ['Login rewards and events', 'The Hotfix 44.1.3 login gift contains 2 built Forma and 100,000 Kuva through December 31, 2026 at 11:59 p.m. ET. The earlier unclaimed Banshee Forma reward has separate eligibility.', 'Claim an eligible one-time gift; use relics and crafting for a repeatable supply.'],
          ],
          note: 'The Market bundle was introduced in Specters of the Rail. Seasonal rewards and event inventories need a current in-game check.',
        } },
        { type: 'tip', title: 'Plan the cost before buying', text: 'If you trade for Platinum, compare the time needed to earn it with opening relics and waiting for the Foundry. Keep enough for other priorities, such as inventory slots. Our [Platinum guide](/guides/platinum) covers trading options.' },
      ],
    },
    {
      id: 'bulk',
      title: 'How to build a useful Forma reserve',
      blocks: [
        { type: 'list', items: [
          '**Keep the Foundry active when you need stock.** Standard Forma takes 23 hours. Claiming the completed item and starting the next craft at your usual login time makes a roughly daily supply practical; it does not start itself.',
          '**Keep blueprints and resources ahead of your next build.** A large blueprint inventory alone does not produce usable Forma. Check your supply of all four crafting resources before a long relic session.',
          '**Finish one planned loadout first.** Budget the polarities it actually needs, then build a reserve for the next item. Spending Forma on every newly acquired weapon can leave your main loadout unfinished.',
          '**Compare built rewards with crafting.** A login gift or Market purchase can bypass Foundry time. Check eligibility, dates and cost first; a one-time gift does not replace a sustainable blueprint and resource supply.',
        ] },
      ],
    },
    {
      id: 'build',
      title: 'Forma crafting recipe and how to apply it',
      blocks: [
        { type: 'p', text: 'Each standard Forma craft consumes **one Forma Blueprint** plus the resources below. The [Warframe Community Developers item data](https://github.com/WFCD/warframe-items/blob/master/data/json/Misc.json) records this recipe; [Update 27.3](https://www.warframe.com/en/patch-notes/pc/27-3-0) established the 23-hour build time.' },
        { type: 'table', table: {
          columns: ['Ingredient or cost', 'For one Forma'],
          rows: [
            ['Credits', '35,000'],
            ['Morphics', '1'],
            ['Neural Sensors', '1'],
            ['Neurodes', '1'],
            ['Orokin Cell', '1'],
            ['Build time', '23 hours'],
          ],
          note: 'Two Forma Blueprints require two separate crafts and twice these resources. The blueprint is consumed when crafting.',
        } },
        { type: 'p', text: 'To polarize eligible equipment, open **Arsenal → Upgrade → Actions → Polarize**. Choose the slot and intended polarity carefully, then review the confirmation. Standard Forma can add, change or remove a polarity and resets the item’s rank. A matching polarity reduces the drain of a normal Mod; Aura and Stance slots affect capacity differently.' },
        { type: 'warn', title: 'Confirm the polarity before spending Forma', text: 'Applying Forma consumes it. If you choose a polarity by mistake, [Warframe Support’s Polarization FAQ](https://support.warframe.com/hc/en-us/articles/200240380-Polarization-and-Forma-FAQ) describes a one-time correction service per account: report the error immediately and avoid polarizing that item again while awaiting Support. Relevel in suitable missions afterward; the number of runs depends on your setup.' },
      ],
    },
    {
      id: 'variants',
      title: 'Standard, Omni, Umbra and Stance Forma',
      blocks: [
        { type: 'table', table: {
          columns: ['Variant', 'Main purpose', 'Before you spend it'],
          rows: [
            ['Standard Forma', 'Choose a normal polarity for a slot on eligible equipment.', 'Plan the Mod you will put there and the other configurations you use.'],
            ['Omni Forma', 'Apply a Universal Polarity to a Mod slot, except for Umbra polarity matching.', 'Formerly Aura Forma; Update 38.5 expanded it beyond Aura slots.'],
            ['Umbra Forma', 'Apply the Umbra polarity for compatible Umbral or Sacrificial Mods.', 'Reserve it for a build that benefits from those Mods.'],
            ['Stance Forma', 'Give the melee Stance slot a Universal Polarity.', 'Useful when swapping Stances with different polarities.'],
          ],
        } },
        { type: 'p', text: '[Techrot Encore’s patch notes](https://www.warframe.com/en/patch-notes/pc/38-5-0) explain the Omni Forma change and list Omni Forma Blueprints in Temporal Archimedea reward pools. Check the exact item name and reward pool when looking for a variant.' },
      ],
    },
    {
      id: 'how-many',
      title: 'How many Forma does your build need?',
      blocks: [
        { type: 'p', text: 'There is no universal Forma count for a weapon or Warframe. It depends on the equipment’s existing polarities, the Mods and ranks you intend to use, its capacity upgrades and whether you need several configurations. Arcanes do not consume Mod capacity.' },
        { type: 'steps', steps: [
          { h: 'Plan the complete Mod setup', p: 'Use the Mod ranks you intend to reach. Check whether a Reactor or Catalyst and any required slot unlocks are already installed; Forma does not replace them.' },
          { h: 'Choose the polarity that solves a real capacity shortage', p: 'Prioritize a high-drain Mod you expect to keep. Check your other configurations before changing the slot: a polarity that helps one build may restrict another.' },
          { h: 'Apply, relevel and test before adding more', p: 'Stop when the build fits and performs as intended. Some equipment has special rank progression after Forma; check that item’s rules separately from its immediate Mod capacity needs.' },
        ] },
        { type: 'p', text: 'For the larger build plan, continue with [How to Build a Warframe or Weapon](/guides/builds). For crafting-material shortages, use the [resource farming guide](/guides/resources).' },
      ],
    },
  ],
  faqs: [
    { q: 'When does the holiday built Forma alert end?', a: 'January 3, 2027 at 11 a.m. ET (16:00 UTC). Complete the Origin System alert before then; the Umbra Forma window ended December 26.' },
    { q: 'Why did I open several relics and get no Forma?', a: 'Relic rewards are random, so a dry streak can happen. Check that your relic contains Forma, inspect its reward slot, and meet the opening requirements. A squad provides more possible choices but cannot guarantee Forma.' },
    { q: 'Should I make Forma relics Radiant?', a: 'Check the slot first. Intact favors a Common Forma reward; refining improves an Uncommon reward’s chance. Uncommon Forma rewards contain two blueprints. Compare the benefit with the Void Traces required.' },
    { q: 'Does a full squad give me four Forma per round?', a: 'No. Each eligible player chooses one of the revealed rewards. A two-blueprint reward gives you two blueprints, but you cannot take all four squad rewards.' },
    { q: 'Can I get built Forma without waiting for the Foundry?', a: 'Yes. Log in after Hotfix 44.1.3 for 2 built Forma and 100,000 Kuva before December 31, 2026 at 11:59 p.m. ET. All players qualify, including those who received Banshee. Separately, players who did not receive the Update 44 Banshee inbox can still claim its one Forma until December 31, 2026; that earlier reward cannot be claimed twice. The in-game Market also sells built Forma. Plague Star has ended.' },
    { q: 'How long does Forma take to craft?', a: 'Standard Forma takes 23 hours. Each craft consumes one blueprint, 35,000 Credits, one Morphics, one Neural Sensors, one Neurodes and one Orokin Cell. Claim the finished Forma before starting another craft.' },
    { q: 'Is Omni Forma the same as Umbra Forma?', a: 'No. Omni Forma, previously called Aura Forma, provides a Universal Polarity that excludes Umbra matching. Umbra Forma applies the dedicated Umbra polarity. Choose the variant for the Mods you actually intend to equip.' },
    { q: 'How many Forma should I put into a build?', a: 'Use the number needed for your chosen Mods and configurations. Plan capacity and polarities first, then relevel and test after each application. There is no fixed count that every build needs.' },
  ],
  related: [
    { label: 'Which relics drop Forma?', to: '/forma-relics', note: 'Find Forma rewards and their relic farming locations.', icon: 'cube-outline' },
    { label: 'Relics & Void Traces', to: '/guides/relics', note: 'Opening relics, refining them and choosing rewards.', icon: 'cube-scan' },
    { label: 'How to Make Platinum', to: '/guides/platinum', note: 'Trading options when budgeting for built Forma.', icon: 'currency-usd' },
    { label: 'Steel Path', to: '/guides/steel-path', note: 'Unlock requirements and preparation for harder missions.', icon: 'skull-outline' },
    { label: 'How to Build a Warframe or Weapon', to: '/guides/builds', note: 'Plan Mods and capacity before spending Forma.', icon: 'wrench-outline' },
    { label: 'Relic Farming', to: '/relic-farming', note: 'Locate the relics needed for your next opening session.', icon: 'map-marker-outline' },
    { label: 'Resource Farming', to: '/guides/resources', note: 'Prepare the materials for your next Foundry craft.', icon: 'database-outline' },
  ],
  sources: [
    { label: 'Warframe — Warframe Over the Holidays (December 24, 2026)', href: 'https://www.warframe.com/en/news/warframe-over-the-holidays' },
    { label: 'Warframe — Hotfix 44.1.3: Arsenal Retuning login gift (October 22, 2026)', href: 'https://www.warframe.com/en/patch-notes/pc/44-1-3' },
    { label: 'Warframe — Update 44: Iceblade of Narin (September 23, 2026)', href: 'https://www.warframe.com/en/patch-notes/pc/44-0-0' },
    { label: 'Warframe — Free Banshee login reward (September 23, 2026)', href: 'https://www.warframe.com/en/news/get-banshee-as-a-free-login-reward-to-celebrate-her-evolution' },
    { label: 'Warframe — Operation: Plague Star 2026 (September 9, 2026)', href: 'https://www.warframe.com/en/news/operation-plague-star-2026' },
    { label: 'Warframe — Official PC Drop Tables', href: 'https://www.warframe.com/droptables' },
    { label: 'Warframe — Relic Hunting 101', href: 'https://www.warframe.com/en/news/relic-hunting-101' },
    { label: 'Warframe — Update 36.1: Uncommon Forma Blueprint quantity', href: 'https://www.warframe.com/en/patch-notes/pc/36-1-0' },
    { label: 'Warframe — Update 27.3: Foundry crafting time', href: 'https://www.warframe.com/en/patch-notes/pc/27-3-0' },
    { label: 'Warframe — Update 38.5: Omni Forma changes', href: 'https://www.warframe.com/en/patch-notes/pc/38-5-0' },
    { label: 'Warframe — Specters of the Rail: Market Forma Bundle', href: 'https://www.warframe.com/en/patch-notes/pc/18-16-0' },
    { label: 'Warframe Support — Polarization and Forma FAQ', href: 'https://support.warframe.com/hc/en-us/articles/200240380-Polarization-and-Forma-FAQ' },
    { label: 'Warframe Community Developers — Forma item and crafting data', href: 'https://github.com/WFCD/warframe-items/blob/master/data/json/Misc.json' },
  ],
}

export default guide
