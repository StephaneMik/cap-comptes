# Cap Itinéraire

Planificateur de trajets pour Xpeng G6 Performance. Application web installable (PC Windows, Android).

- Consommation calculée selon la vitesse moyenne saisie par type de route, la température, la pluie, la charge et le relief
- Correction réglable à partir d'une consommation lue dans la voiture
- Bornes filtrées par réseau (préféré, en appoint, ignoré), puissance souhaitée et distance ; détour calculé par la route
- État en direct des bornes en France : libres, occupées, hors service
- % de batterie réglable à destination, en arrivant à chaque borne et en repartant
- Arrêts proposés automatiquement ou choisis à la main ; ouverture dans Google Maps
- Passage d'un appareil à l'autre par un lien contenant le trajet

Les réglages restent sur l'appareil. Les lieux saisis et le tracé sont envoyés aux services utilisés :
Géoplateforme IGN (adresses, altitudes), Photon (adresses hors de France), OSRM (itinéraires), Overpass (bornes hors de France), OpenStreetMap (fond de carte).

## Bornes
`bornes-france.json` vient de la base nationale IRVE (transport.data.gouv.fr, Licence Ouverte). Le workflow `bornes.yml` le reconstruit
chaque lundi ; à la main : `python3 itineraire/outils/bornes.py`. L'état en direct est lu à l'ouverture d'un trajet puis toutes les 5 min.

Limites : pas de trafic, de vent, de péage ni de prévision d'occupation ; pas d'état en direct hors de France ; courbes de recharge approchées.

## Essai et tests
    python3 -m http.server 8765      # puis http://localhost:8765/itineraire/
    node --test itineraire/tests/*.test.js
