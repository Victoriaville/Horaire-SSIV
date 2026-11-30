# Consignes du projet

## Modifications et branche test

Avant toute modification, expliquer les changements, les fichiers concernés, les risques et le retour arrière, puis attendre mon accord. Cet accord autorise aussi à committer et pousser automatiquement ces changements sur la branche `test`, sans deuxième confirmation.

Si une modification est très risquée et qu’il serait utile de la conserver localement avant de la pousser sur `test`, m’en aviser avant la modification et expliquer pourquoi. Je choisirai alors s’il faut la garder locale ou la pousser.

Toute publication sur `main` ou en Production exige toujours mon accord explicite.

## Connexion dans l’aperçu v0

- Dans un nouveau chat ou après une reprise de l’espace de travail, vérifier l’adresse exacte de l’aperçu actif dans les informations de l’espace de travail. Si elle n’est pas disponible, demander l’adresse à l’utilisateur. Ne jamais la déduire des en-têtes d’une requête.
- Vérifier la configuration en place avant de proposer une correction. Actuellement, `next.config.mjs` autorise une adresse fixe pour les Server Actions en développement ; une variable dans `.env.local` ne sera prise en compte que si la configuration est adaptée pour la lire.
- Si l’adresse configurée est absente ou différente de l’aperçu actif, expliquer les changements envisagés, les fichiers concernés, les risques et le retour arrière, puis obtenir l’accord explicite de l’utilisateur avant toute modification. Ne pas modifier une configuration qui fonctionne simplement parce qu’un nouveau chat a commencé.
- Pour éviter de modifier le code à chaque changement d’adresse, proposer, si nécessaire, d’adapter `next.config.mjs` afin de lire une origine locale propre à SSIV uniquement en développement. Après accord, définir `SSIV_V0_PREVIEW_ORIGIN` dans `.env.local` avec l’origine HTTPS exacte, sans chemin ni caractère générique ; préserver toute autre variable présente. Valider l’origine et utiliser uniquement son hôte exact dans les origines autorisées par Next.js.
- Ne jamais enregistrer `.env.local` dans Git ni y copier de secret. Ne pas modifier les origines de confiance de production. Les branches créées avant l’ajout de ces consignes ou de la configuration nécessaire ne les contiennent pas automatiquement.
- Vérifier que l’application prend en compte la configuration. Avant toute connexion de test qui écrit une session, vérifier l’isolation des environnements et obtenir les autorisations nécessaires. Si un redémarrage de l’aperçu est nécessaire, en informer l’utilisateur et obtenir son accord avant de le faire.
