# OnMove Exporter

Exporte les sessions GPS d'une montre Decathlon/Géonaute OnMove 700 au format GPX, directement depuis le navigateur via WebSerial.

Au début des années 2000/2010, Decathlon faisait des montres running à des prix plus abordables que les principaux acteurs du marché (Garmin, Polar, Suunto, etc) en réutilisant des modules type GlobalSat GH-XXX.
Cela donne une montre de course fonctionnelle (en tout cas pour l'époque). Malheureusement ces dernières ne sont plus supportées depuis quelques années (https://support.decathlon.fr/onmove-700). Une mise à jour permettant de convertir la onmove 700 en 710 a existé, mais plus trouvable en dehors de sites douteux.

Les montres de sport de 2026 sont bien plus abouties, mais pour ceux qui ont toujours une vieille montre OnMove qui dépérit dans un tiroir, qui en ont marre d'avoir 10 notifications par minute et qui voudraient s'en servir à nouveau, voici un petit utilitaire minimal pour le faire. C'est du JavaScript qui utilise WebSerial pour se connecter à la montre (testé dans Chrome sous Windows (edge) et Linux).

Une install est dispo sur mon serveur: https://moulinette.org/onmove/

Ceux qui voudraient le faire tourner en local, il faut un serveur HTTP qui sert sur localhost, ou capable de servir de manière sécurisée avec TLS (exigence de WebSerial) et poser le code HTML/JavaScript dessus (oui ça ne fonctionne pas via http://IP).

L'utilitaire permet de voir le contenu de la montre (données de config comme la date/heure courantes, infos (poids/taille) de l'utilisateur, etc) et évidemment exporter les traces au format .GPX pour ensuite les uploader sur un service (Garmin/Strava) ou les utiliser dans une solution auto-hébergée ([FitTrackee](https://codeberg.org/FitTrackee/FitTrackee)/[Endurain](https://endurain.com/)/etc).