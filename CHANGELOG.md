# Changelog

## 0.1.1

### Documentation
- README demo GIF, recorded on a restyled example page.

## 0.1.0

First release: `watch()`, `describe()`, and eight detectors (rage click, dead click, error click, thrashed cursor, exit intent, rage scroll, U-turn, form abandon), taken from [uxaura](https://www.npmjs.com/package/uxaura) and made framework-free.

Fixed on the way out of uxaura:
- U-turn only counted the starting page for the first 6 s after load, so anyone who read it longer never triggered one. It now measures time spent on the page they bounced off.
- Dead click now counts DOM changes still queued when its check runs.
