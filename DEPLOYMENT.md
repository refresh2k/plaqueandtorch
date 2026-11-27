# Deployment notes

Internal operations notes, moved out of the README.

## Remote Config

- `active_marker_set` in `remoteconfig.template.json` is an inert legacy
  parameter; the app ships one national set (`united-states`) and the
  fetched value never narrows it.

## AI quota project

- AI cloud calls target the separate quota project staged in
  `quota-firebase-config.json` (`fb-ailogic26vrt-3326`), not the hosting
  project. See `QUOTA-POINTBACK.md` for the point-back plan when that
  quota window ends.
- Cloud features always degrade to offline fallbacks and never block
  the game.
