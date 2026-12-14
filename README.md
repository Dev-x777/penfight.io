# PenFight Arena

A polished, interactive multiplayer **Pen Fight Game** playable directly in the browser — featuring realistic 2D rigid-body pen physics, multiple tabletop arenas, custom stadium builder, real-time server-authoritative multiplayer matchmaking, Google Sign-In with unique usernames, ELO leaderboards, player profiles, match history, synthesized Web Audio sound effects, and physics-simulating AI opponents.

## Features

- **2D Rigid-Body Pen Physics (`shared/physics.ts`)**: Capsule rigid-body collisions, momentum transfer, off-center strike spin torque (`hitOffset`), surface-specific friction, obstacle rebounds, speed strips, sticky zones, and open-edge teeter/ring-outs.
- **Arenas & Custom Stadium Builder**:
  - **School Desk**: Classic laminate bench with pink eraser bumper, steel ruler guard, sticky note zone, and 4 open edges.
  - **Study Table**: Walnut desk with felt mat friction zone, ceramic coffee mug, lamp base, and sketchbook.
  - **Classroom**: Long double bench with top chalk-tray guard rail, pencil pouch, and textbooks.
  - **Wooden Table**: Glossy mahogany surface with low friction and cork coaster bumpers.
  - **Custom Stadiums**: Includes **Ink Bowl Stadium** & **Neon Pinball Arena**, plus a visual **Custom Stadium Designer** to build and save your own arenas.
- **Real-Time Multiplayer (`server/multiplayer.ts`)**:
  - Ranked 1v1 & Casual 1v1 online matchmaking queues
  - Host public lobbies or private 6-character Room Code duels
  - Server-authoritative deterministic simulation, live opponent aim preview, turn timer, reconnect grace window, quick emotes, and rematch voting
- **Single-Player VS AI & Local 2P**:
  - 4 AI difficulty tiers (`Easy`, `Medium`, `Hard`, `Insane`) powered by live physics simulation lookahead
  - Local 2-player pass-and-play mode
- **Google Sign-In, Profiles & Rankings**:
  - Real Google Identity Services / OAuth 2.0 ID token verification (`GOOGLE_CLIENT_ID`), plus built-in local Google Demo Account Sign-In out of the box
  - Claim a unique case-insensitive username, track ELO & Rank Tiers, view match history, and browse the global leaderboard

## Quick Start

### 1. Install dependencies
```bash
npm install
```

### 2. Development mode (hot-reloading server + Vite client)
```bash
npm run dev
```
- Client runs at `http://localhost:5173` (proxying `/api` and `/ws` to `http://localhost:3001`).

### 3. Production build & launch
```bash
npm run build
npm start
```
- Serves both the built React app and WebSocket/API server together at `http://localhost:3001`.

### 4. Run tests & typecheck
```bash
npm test
npm run typecheck
```

## Optional Live Google Sign-In Configuration

Copy `.env.example` to `.env` and add your Google Cloud OAuth 2.0 Web Client ID to use production Google Sign-In instead of the local demo account chooser:

```env
PORT=3001
JWT_SECRET=your-strong-random-secret
GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
ALLOW_DEMO_GOOGLE_AUTH=false
```
