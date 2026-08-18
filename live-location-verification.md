# Live Location Verification Notes

The managed development server restarted successfully and is serving the project on **http://localhost:3000/**. The desktop dashboard remains visually stable after the live-location changes, with the selected-location card preserving its permission state and retry affordance while the location watcher operates in the background.

The browser will request permission on load. After permission is granted, the implementation uses `watchPosition`, reverse-geocodes the visitor’s updated coordinates, refreshes Open-Meteo weather, and ignores movements smaller than 350 metres to avoid unnecessary API traffic. The watcher is cleared when the dashboard unmounts.
