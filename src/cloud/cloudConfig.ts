export const firebaseConfig = {
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY || "AIzaSyDtIjJB1Wqh4_qW6wCUMCQz3vH3n9R4Zp8",
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || "tenno-hub.firebaseapp.com",
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || "tenno-hub",
    appId: import.meta.env.VITE_FIREBASE_APP_ID || "1:675144113827:web:d40661b76e2fde79c76916",
};

export const cloudConfigured = Object.values(firebaseConfig).every(value => typeof value === "string" && value.trim().length > 0);
