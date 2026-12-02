/**
 * Firebase web config (Project settings → General → Your apps). These values identify the project
 * to the browser; they are not secrets. Access is controlled by firestore.rules.
 * While apiKey is empty the app runs in local-only mode (data in this browser, no sign-in).
 */
export const firebaseConfig = {
  apiKey: 'AIzaSyDn53IV31vv75FJETwthTNmH-GbGcZagWs',
  authDomain: 'statline-fitness.firebaseapp.com',
  projectId: 'statline-fitness',
  storageBucket: 'statline-fitness.firebasestorage.app',
  messagingSenderId: '318912959704',
  appId: '1:318912959704:web:b96dd76ee779d35f96f3ad',
};
