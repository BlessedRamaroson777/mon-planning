# Mon planning (Expo / React Native)

## Lancer en test (téléphone Android/iOS)
1. `npm install`
2. `npx expo install --fix`   (aligne les versions)
3. `npx expo start` puis scanne le QR avec Expo Go

## Vraie app installable (APK Android)
1. `npm i -g eas-cli && eas login`
2. `eas build -p android --profile preview`
3. Télécharge l’APK, installe-le sur ton téléphone.

Les notifications du matin sont locales (pas de serveur) : elles marchent mieux dans l’APK que dans Expo Go.
