# Cap Itinéraire

Planificateur de trajets pour Xpeng G6 Performance. Application web installable (PC Windows, Android).

- Consommation calculée selon la vitesse moyenne saisie par type de route, la température, la pluie, la charge et le relief
- Correction réglable à partir d'une consommation lue dans la voiture
- Bornes filtrées par opérateur (Electra, Atlante, Ionity…), puissance et distance ; détour calculé par la route
- Arrêts proposés automatiquement ou choisis à la main ; ouverture dans Google Maps
- Passage d'un appareil à l'autre par un lien contenant le trajet

Les réglages restent sur l'appareil. Les lieux saisis et le tracé sont envoyés aux services utilisés :
Géoplateforme IGN (adresses, altitudes), Photon (adresses hors de France), OSRM (itinéraires), Overpass (bornes), OpenStreetMap (fond de carte).

Limites : pas de trafic, de vent, de péage ni d'occupation des bornes ; courbes de recharge approchées.

## Essai et tests
    python3 -m http.server 8765      # puis http://localhost:8765/itineraire/
    node --test itineraire/tests/*.test.js
