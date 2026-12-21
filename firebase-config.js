// Firebase web app settings for accounts, cloud sync and the leaderboard.
// Firebase console -> Project settings -> Your apps -> Web app -> "SDK setup and configuration" -> Config.
// These values are public by design; the database rules in firestore.rules are what protect the data.
export default {
  apiKey: "AIzaSyCfeZ2V3zffZKBTS8FAkrNnpipECxXcPBQ",
  authDomain: "quickfire-d3b93.firebaseapp.com",
  projectId: "quickfire-d3b93",
  storageBucket: "quickfire-d3b93.firebasestorage.app",
  messagingSenderId: "788690349581",
  appId: "1:788690349581:web:ab613ceef9d66457c52f44",
  // Notifications: the public web-push key (Project settings -> Cloud Messaging -> Web Push certificates)
  // and the sender web app (Google Apps Script "Tickmath notifications", code in tools/push-sender.gs).
  // Host accounts (the owner's two Google sign-ins): they get the Host dashboard. firestore.rules lists the same IDs.
  hosts: ["NWUFIfF3Q1VMobygTIsHTBbQDgl2", "yWPlNqw73VYYnDRrPr1gC0i8UFa2"],
  vapidKey: "BO-S7T188jjhch04IXBry-5Fb26Mk3B117pceB5-csk6X4GlF2uNhFsrTq9nw7_b02cNVNF3EQpZWYGJP4uZxwY",
  pushUrl: "https://script.google.com/macros/s/AKfycbwoJp2na3S23lUuqZJ96RwIZ8R1-iYpgWxh4yfwjdL7MXMm8063NiN8B7FTSBQ3qsdRXQ/exec"
};
