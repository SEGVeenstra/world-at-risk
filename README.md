# World at Risk — demo

Turn-based strategiespel in de stijl van Risk, met verschillende eenheden, gebiedscapaciteit en gebiedsbonussen. Je speelt in 3D (three.js) tegen 1 tot 3 computertegenstanders.

## Starten

```bash
npm install
npm run dev
```

Open daarna http://localhost:5173.

## Structuur

| Bestand | Inhoud |
| --- | --- |
| `src/config.js` | **Alle balans:** eenheden, prijzen, groottes, bonussen en dobbelregels |
| `src/map.js` | Procedurele hex-kaart: eiland, gebieden, buren, capaciteit en bonussen |
| `src/combat.js` | Dobbelgevecht met modifiers, plus een Monte-Carlo-simulatie voor de winkans |
| `src/game.js` | Spelstatus en regels: kopen, aanvallen, veroveren en verplaatsen |
| `src/ai.js` | Computertegenstander |
| `src/render.js`, `src/models.js` | three.js-scène en low-poly modellen |
| `src/main.js` | Interface en interactie |

## Regels in het kort

- **Beurt:** Kopen → Aanvallen → Verplaatsen.
- **Inkomen:** 3 + 1 per gebied + bonussen (🛢️ olieveld +3, 🏙️ stad +2). Een 🏰 fort geeft +1 op elke verdedigingsworp.
- **Capaciteit:** een gebied biedt plaats aan 8 (klein) tot 20 (groot) plekken. Een soldaat neemt 1 plek in, een tank 3 en een bunker of antitankgeschut 2.
- **Gevecht:** de aanvaller gooit tot 3 dobbelstenen, de verdediger tot 2. De hoogste worpen worden paarsgewijs vergeleken en bij gelijkspel wint de verdediger. Elke eenheid telt een modifier op bij zijn worp: een basiswaarde plus een bonus tegen het type tegenstander.
- **Vaste eenheden** (bunker, antitankgeschut) kunnen niet aanvallen en niet verplaatsen, maar zijn goedkoop en sterk in de verdediging.
