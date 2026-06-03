Digital Impact V4.5.0 - correction login

Probleme corrige:
- start.bat lance scripts/start-oneclick.js.
- Avant, le launcher pouvait utiliser un mot de passe aleatoire dans .runtime/oneclick-secrets.json au lieu du mot de passe .env.
- Resultat: l'ecran affichait admin / DigitalImpactAdmin!2026, mais le backend attendait un autre mot de passe.

Identifiants superviseur apres correction:
- Identifiant: admin
- Mot de passe: DigitalImpactAdmin!2026

Utilisation Windows:
1) Fermer l'application Digital Impact.
2) Double-cliquer stop.bat si une ancienne instance tourne encore.
3) Double-cliquer start.bat.
4) Se connecter avec les identifiants ci-dessus.

Base de donnees:
- Mode local par defaut: JSON dans data/db.json.
- Au demarrage, le compte admin est cree automatiquement si la base est vide.
- FORCE_BOOTSTRAP_ADMIN_SYNC=true force la synchronisation du mot de passe admin avec .env.
- Option production: PostgreSQL via docker-compose.yml / DB_DRIVER=postgres / DATABASE_URL.
