import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Phone, MapPin, Camera, User, LogOut, Send, Eye, Upload, CheckCircle, AlertCircle, Loader2 } from 'lucide-react';

// Import statements for external libraries (these would be loaded via CDN or npm in a real app)
declare global {
  interface Window {
    firebase: any;
    L: any;
  }
}

const CivicPulseApp: React.FC = () => {
  // Authentication states
  const [authState, setAuthState] = useState<'loading' | 'login' | 'profile' | 'dashboard'>('loading');
  const [user, setUser] = useState<any>(null);
  const [userProfile, setUserProfile] = useState<any>(null);
  
  // Login form states
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [status, setStatus] = useState({ message: '', type: 'info' as 'info' | 'success' | 'error' });
  const [confirmationResult, setConfirmationResult] = useState<any>(null);
  const [recaptchaVerifier, setRecaptchaVerifier] = useState<any>(null);
  
  // Profile form states
  const [profillocname, setProfillocname] = useState<string>('');
  const [profileName, setProfileName] = useState('');
  const [profileSelectedLocation, setProfileSelectedLocation] = useState<{ lat: number; lng: number } | null>(null);
  
  // Dashboard states
  const [currentView, setCurrentView] = useState<'status' | 'complaint'>('status');
  const [complaints, setComplaints] = useState<any[]>([]);
  const [complaintDescription, setComplaintDescription] = useState('');
  const [selectedPhoto, setSelectedPhoto] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [locationName, setLocationName] = useState<string>('');
  const [selectedLocation, setSelectedLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [mapType, setMapType] = useState<'street' | 'satellite'>('street');
  
  // FCM state
  const [messaging, setMessaging] = useState<any>(null);
  
  // Map refs
  const mapRef = useRef<HTMLDivElement>(null);
  const profileMapRef = useRef<HTMLDivElement>(null);
  const mapInstance = useRef<any>(null);
  const profileMapInstance = useRef<any>(null);
  const marker = useRef<any>(null);
  const profileMarker = useRef<any>(null);

  // Firebase configuration
  const firebaseConfig = {
    apiKey: "AIzaSyAMsK0XzP1n1lYCaKNb08KP8Fio-Yw69D0",
    authDomain: "sihproject-700b0.firebaseapp.com",
    projectId: "sihproject-700b0",
    storageBucket: "sihproject-700b0.appspot.com",
    messagingSenderId: "233272893337",
    appId: "1:233272893337:web:abab052f829e9cf37abd08",
    measurementId: "G-LFQRBCJVGT"
  };

  const IMGBB_API_KEY = 'c889b917e96bf3afc97bf8b828226ad1';
  const GEMINI_API_KEY = 'AIzaSyCaz4mHIoWr7OhmH8dtCZrwQYkct3zeWMA';
  
  // Replace this with your actual VAPID key from Firebase Console > Project Settings > Cloud Messaging
  const VAPID_KEY = 'BLqWM8vNBZ49lmOkSRNBrgpDZoeCPCtPyHmB-8vrMMiWld37irqZlDythcO2YehJn8N9KMGfeeFNWOPuBLyMylA';

  // Update status helper
  const updateStatus = (message: string, type: 'info' | 'success' | 'error') => {
    setStatus({ message, type });
    setTimeout(() => setStatus({ message: '', type: 'info' }), 5000);
  };

  // Delete complaint functionality (moved inside component)
  const deleteComplaint = async (complaintId: string, photoDeleteUrl: string | null = null) => {
    if (!confirm('Are you sure you want to delete this complaint? This action cannot be undone.')) {
      return;
    }

    try {
      updateStatus('Deleting complaint...', 'info');
      const db = window.firebase.firestore();
      const auth = window.firebase.auth();

      // Delete from Firebase
      await db.collection("complaints").doc(complaintId).delete();

      // Delete photo from ImgBB if exists
      if (photoDeleteUrl) {
        try {
          await fetch(photoDeleteUrl, { method: 'GET' });
          console.log('Photo deleted from ImgBB');
        } catch (error) {
          console.warn('Failed to delete photo from ImgBB:', error);
        }
      }

      // Remove from user's complaints array
      try {
        await db.collection("users").doc(auth.currentUser.uid).update({
          complaints: window.firebase.firestore.FieldValue.arrayRemove(complaintId)
        });
      } catch (error) {
        console.warn('Failed to update user profile:', error);
      }

      updateStatus('Complaint deleted successfully', 'success');
      
      // Refresh the complaints list
      await loadComplaints(auth.currentUser.uid);

    } catch (error: any) {
      console.error('Error deleting complaint:', error);
      updateStatus(`Error deleting complaint: ${error.message}`, 'error');
    }
  };

  // Get location name from coordinates
  const getLocationName = async (lat: number, lng: number): Promise<string> => {
    try {
      const response = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=14&addressdetails=1`,
        {
          headers: {
            'User-Agent': 'CivicPulse/1.0'
          }
        }
      );
      
      if (response.ok) {
        const data = await response.json();
        return data.display_name || `Location at ${lat.toFixed(4)}, ${lng.toFixed(4)}`;
      }
    } catch (error) {
      console.warn('Geocoding error:', error);
    }
    return `Location at ${lat.toFixed(4)}, ${lng.toFixed(4)}`;
  };

  // Load external scripts
  const loadScript = (src: string): Promise<void> => {
    return new Promise((resolve, reject) => {
      if (document.querySelector(`script[src="${src}"]`)) {
        resolve();
        return;
      }
      const script = document.createElement('script');
      script.src = src;
      script.onload = () => resolve();
      script.onerror = () => reject(new Error(`Failed to load script: ${src}`));
      document.head.appendChild(script);
    });
  };

  // Initialize reCAPTCHA
  const initRecaptcha = () => {
    try {
      if (window.firebase && window.firebase.auth) {
        const recaptcha = new window.firebase.auth.RecaptchaVerifier('recaptcha-container', {
          size: 'invisible',
          callback: () => console.log('reCAPTCHA solved')
        });
        setRecaptchaVerifier(recaptcha);
      }
    } catch (error) {
      console.error('reCAPTCHA initialization error:', error);
    }
  };

  // Initialize Firebase
  useEffect(() => {
    const initFirebase = async () => {
      try {
        if (!window.firebase) {
          await loadScript('https://www.gstatic.com/firebasejs/10.12.0/firebase-app-compat.js');
          await loadScript('https://www.gstatic.com/firebasejs/10.12.0/firebase-auth-compat.js');
          await loadScript('https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore-compat.js');
          await loadScript('https://www.gstatic.com/firebasejs/10.12.0/firebase-messaging-compat.js');
        }
        
        if (!window.firebase.apps.length) {
          window.firebase.initializeApp(firebaseConfig);
        }
        
        const app = window.firebase.app();
        const auth = app.auth();
        const db = app.firestore();
        
        // Initialize Firebase Messaging
        try {
          const messagingInstance = app.messaging();
          setMessaging(messagingInstance);
          console.log('Firebase Messaging initialized');
        } catch (error) {
          console.error('Firebase Messaging initialization error:', error);
        }
        
        auth.onAuthStateChanged(async (user: any) => {
          if (user) {
            setUser(user);
            const doc = await db.collection("users").doc(user.uid).get();
            if (doc.exists) {
              setUserProfile(doc.data());
              await loadComplaints(user.uid);
              setAuthState('dashboard');
            } else {
              setAuthState('profile');
            }
          } else {
            setUser(null);
            setUserProfile(null);
            setAuthState('login');
            setTimeout(initRecaptcha, 300);
          }
        });
      } catch (error) {
        console.error('Firebase initialization error:', error);
        updateStatus('Failed to initialize authentication', 'error');
      }
    };

    initFirebase();
  }, []);

  // Setup FCM notifications
  useEffect(() => {
    if (messaging && user) {
      const setupNotifications = async () => {
        try {
          // Request notification permission
          const permission = await Notification.requestPermission();
          
          if (permission === 'granted') {
            console.log('Notification permission granted');
            
            // Get FCM token
            try {
              const token = await messaging.getToken({ vapidKey: VAPID_KEY });
              
              if (token) {
                console.log('FCM Token:', token);
                
                // Save token to user profile
                const db = window.firebase.firestore();
                await db.collection("users").doc(user.uid).update({
                  fcmToken: token,
                  lastTokenUpdate: window.firebase.firestore.FieldValue.serverTimestamp()
                });
                
                updateStatus('Notifications enabled successfully', 'success');
              } else {
                console.log('No registration token available');
              }
            } catch (tokenError) {
              console.error('Error getting FCM token:', tokenError);
              updateStatus('Failed to setup notifications', 'error');
            }
          } else {
            console.log('Notification permission denied');
            updateStatus('Notification permission denied', 'error');
          }
          
          // Handle foreground messages
          messaging.onMessage((payload: any) => {
            console.log('Message received in foreground:', payload);
            
            // Display notification manually for foreground messages
            if (payload.notification) {
              const { title, body } = payload.notification;
              
              // Show browser notification
              if (Notification.permission === 'granted') {
                new Notification(title, {
                  body: body,
                  icon: '/favicon.ico'
                });
              }
              
              // Also show in-app notification
              updateStatus(`${title}: ${body}`, 'info');
            }
          });
          
        } catch (error) {
          console.error('Error setting up notifications:', error);
          updateStatus('Failed to setup notifications', 'error');
        }
      };

      setupNotifications();
    }
  }, [messaging, user]);

  // Load Leaflet maps
  useEffect(() => {
    const loadLeaflet = async () => {
      try {
        if (!window.L) {
          await loadScript('https://unpkg.com/leaflet@1.9.4/dist/leaflet.js');
        }
      } catch (error) {
        console.error('Leaflet loading error:', error);
      }
    };
    loadLeaflet();
  }, []);

  // Send OTP
  const sendOTP = async () => {
    if (!/^[0-9]{10}$/.test(phone)) {
      updateStatus('Please enter a valid 10-digit phone number', 'error');
      return;
    }

    try {
      const auth = window.firebase.auth();
      const fullPhone = '+91' + phone;
      const result = await auth.signInWithPhoneNumber(fullPhone, recaptchaVerifier);
      setConfirmationResult(result);
      updateStatus(`OTP sent to ${fullPhone}`, 'success');
    } catch (error: any) {
      updateStatus(`Error: ${error.message}`, 'error');
    }
  };

  // Verify OTP
  const verifyOTP = async () => {
    if (!confirmationResult || !otp.trim()) {
      updateStatus('Please enter the OTP', 'error');
      return;
    }

    try {
      await confirmationResult.confirm(otp.trim());
      updateStatus('Verified successfully!', 'success');
    } catch (error: any) {
      updateStatus('Invalid OTP', 'error');
    }
  };

  // Initialize profile map
  const initProfileMap = useCallback(() => {
    if (!window.L || !profileMapRef.current) return;

    try {
      if (profileMapInstance.current) {
        profileMapInstance.current.remove();
      }

      const map = window.L.map(profileMapRef.current).setView([20.5937, 78.9629], 5);
      window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png').addTo(map);

      map.on('click', async (e: any) => {
        const { lat, lng } = e.latlng;
        setProfileSelectedLocation({ lat, lng });

        try {
          const name = await getLocationName(lat, lng);
          setProfillocname(name);

          if (profileMarker.current) {
            profileMarker.current
              .setLatLng(e.latlng)
              .bindPopup(name)
              .openPopup();
          } else {
            profileMarker.current = window.L.marker(e.latlng)
              .addTo(map)
              .bindPopup(name)
              .openPopup();
          }
        } catch (err) {
          console.error("Error fetching location name:", err);
          if (profileMarker.current) {
            profileMarker.current
              .setLatLng(e.latlng)
              .bindPopup("Selected Location")
              .openPopup();
          } else {
            profileMarker.current = window.L.marker(e.latlng)
              .addTo(map)
              .bindPopup("Selected Location")
              .openPopup();
          }
        }
      });

      profileMapInstance.current = map;
    } catch (error) {
      console.error('Profile map initialization error:', error);
    }
  }, []);

  // Save profile
  const saveProfile = async () => {
    if (!profileName.trim() || !profileSelectedLocation) {
      updateStatus('Please fill in your name and select a location', 'error');
      return;
    }

    try {
      const auth = window.firebase.auth();
      const db = window.firebase.firestore();
      const user = auth.currentUser;

      await db.collection("users").doc(user.uid).set({
        uid: user.uid,
        phone: user.phoneNumber,
        name: profileName.trim(),
        coords: profileSelectedLocation,
        complaints: [],
        flags: [],
        defaultlocation: profillocname,
        complaintLocations: [],
        createdAt: window.firebase.firestore.FieldValue.serverTimestamp()
      });
      updateStatus('Profile saved successfully!', 'success');
      setTimeout(() => {
        setAuthState('dashboard');
        setCurrentView('complaint');
      }, 1500);
    } catch (error: any) {
      updateStatus(`Error saving profile: ${error.message}`, 'error');
    }
  };

  // Use current location for profile
  const useCurrentLocationForProfile = () => {
    if (!navigator.geolocation) {
      updateStatus('Geolocation not supported', 'error');
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        setProfileSelectedLocation({ lat: latitude, lng: longitude });
        
        if (profileMapInstance.current) {
          const newLatLng = window.L.latLng(latitude, longitude);
          profileMapInstance.current.setView(newLatLng, 15);
          
          if (profileMarker.current) {
            profileMarker.current.setLatLng(newLatLng);
          } else {
            profileMarker.current = window.L.marker(newLatLng).addTo(profileMapInstance.current);
          }
          profileMarker.current.bindPopup('Your Location').openPopup();
        }
        updateStatus('Location updated successfully', 'success');
      },
      (error) => {
        updateStatus('Unable to get your location', 'error');
      }
    );
  };

  // Initialize complaint map
  const initComplaintMap = useCallback(() => {
    if (!window.L || !mapRef.current) return;

    try {
      if (mapInstance.current) {
        mapInstance.current.remove();
      }

      const map = window.L.map(mapRef.current).setView([20.5937, 78.9629], 5);
      
      const streetLayer = window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '© OpenStreetMap contributors'
      });
      
      const satelliteLayer = window.L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
        attribution: 'Tiles © Esri'
      });
      
      if (mapType === 'satellite') {
        satelliteLayer.addTo(map);
      } else {
        streetLayer.addTo(map);
      }
      
      map.streetLayer = streetLayer;
      map.satelliteLayer = satelliteLayer;

      map.on('click', async (e: any) => {
        const { lat, lng } = e.latlng;
        setSelectedLocation({ lat, lng });
        
        const name = await getLocationName(lat, lng);
        setLocationName(name);
        
        if (marker.current) {
          marker.current.setLatLng(e.latlng);
        } else {
          marker.current = window.L.marker(e.latlng).addTo(map);
        }
        marker.current.bindPopup(`📍 ${name}`).openPopup();
      });

      mapInstance.current = map;

      if (userProfile?.coords && userProfile.coords.lat != null && userProfile.coords.lng != null) {
        const userLatLng = window.L.latLng(userProfile.coords.lat, userProfile.coords.lng);
        map.setView(userLatLng, 15);
      }
    } catch (error) {
      console.error('Complaint map initialization error:', error);
    }
  }, [userProfile, mapType]);

  // Load complaints
  const loadComplaints = async (userId: string) => {
    try {
      const db = window.firebase.firestore();
      const querySnapshot = await db.collection("complaints")
        .where("userId", "==", userId)
        .get();

      const loadedComplaints: any[] = [];
      querySnapshot.forEach((doc) => {
        loadedComplaints.push({
          id: doc.id,
          ...doc.data()
        });
      });

      setComplaints(loadedComplaints);
    } catch (error) {
      console.error('Error loading complaints:', error);
      updateStatus('Error loading complaints', 'error');
    }
  };

  // Handle photo selection
  const handlePhotoSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    
    if (!file.type.startsWith('image/')) {
      updateStatus('Please select a valid image file', 'error');
      return;
    }
    
    if (file.size > 5 * 1024 * 1024) {
      updateStatus('File size must be less than 5MB', 'error');
      return;
    }
    
    setSelectedPhoto(file);
    const reader = new FileReader();
    reader.onload = (e) => setPhotoPreview(e.target?.result as string);
    reader.readAsDataURL(file);
  };

  // Upload image to ImgBB
  const uploadImage = async (file: File): Promise<string> => {
    const formData = new FormData();
    formData.append('image', file);

    const response = await fetch(`https://api.imgbb.com/1/upload?key=${IMGBB_API_KEY}`, {
      method: 'POST',
      body: formData
    });

    const data = await response.json();
    if (data.success) return data.data.url;
    throw new Error('Image upload failed');
  };

  // AI Analysis function
  const analyzeWithAI = async (description: string, photoFile?: File) => {
    const prompt = `You are an AI assistant analyzing civic complaints with a focus on HUMAN SUFFERING and community impact.

CRITICAL: When assessing criticality, prioritize HUMAN SUFFERING above all else and also assign time limit based on complexity and criticality we will use it for department rating:
- HIGH: Immediate threat to life, severe health risks, vulnerable populations at risk, basic human needs compromised
- MEDIUM: Moderate health/safety concerns, quality of life significantly impacted, potential for escalation
- LOW: Minor inconveniences, aesthetic issues, non-urgent maintenance

DEPARTMENT CATEGORIES - You MUST choose ONLY from these 4 departments:
- "municipality": Roads, drainage, waste management, water supply, sewage, parks, public facilities
- "electricity": Power outages, electrical hazards, streetlights, electrical infrastructure
- "fire": Fire hazards, fire safety violations, emergency access issues, fire department related
- "safety": Crime, security, traffic safety, public safety concerns, dangerous conditions

Analyze this complaint: "${description}"
    
Respond with ONLY this JSON format:
{
  "criticality": "low|medium|high",
  "departments": ["municipality|electricity|fire|safety"],
  "synopsis": "brief summary",
  "estimatedWorkers": 1-10,
  "complexity": "low|medium|high"
  "time limit:"0-72 hours"
}`;

    try {
      let parts = [{ text: prompt }];

      if (photoFile) {
        const reader = new FileReader();
        const base64 = await new Promise<string>((resolve) => {
          reader.onload = () => resolve(reader.result as string);
          reader.readAsDataURL(photoFile);
        });

        parts.push({
          inlineData: {
            mimeType: photoFile.type,
            data: base64.split(',')[1]
          }
        });
      }

      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${GEMINI_API_KEY}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts }] })
      });

      const data = await response.json();
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
      
      const jsonMatch = text.match(/\{[^}]*\}/);
      if (jsonMatch) {
        return JSON.parse(jsonMatch[0]);
      }
    } catch (error) {
      console.error('AI analysis error:', error);
    }

    return {
      criticality: 'medium',
      departments: ['municipality'],
      synopsis: 'Manual review required',
      estimatedWorkers: 2,
      complexity: 'medium'
    };
  };

  // Submit complaint
  const submitComplaint = async () => {
    if (!complaintDescription.trim()) {
      updateStatus('Please describe the issue', 'error');
      return;
    }

    if (!selectedLocation) {
      updateStatus('Please select a location on the map', 'error');
      return;
    }

    setIsSubmitting(true);
    updateStatus('Submitting complaint...', 'info');

    try {
      let photoUrl = null;
      if (selectedPhoto) {
        updateStatus('Uploading photo...', 'info');
        photoUrl = await uploadImage(selectedPhoto);
      }

      updateStatus('Analyzing complaint...', 'info');
      const aiAnalysis = await analyzeWithAI(complaintDescription, selectedPhoto || undefined);

      const complaintData = {
        userId: user.uid,
        userName: userProfile?.name || 'Unknown',
        userPhone: userProfile?.phone || user.phoneNumber,
        description: complaintDescription.trim(),
        photoUrl,
        location: new window.firebase.firestore.GeoPoint(selectedLocation.lat, selectedLocation.lng),
        locationName: locationName || `Location at ${selectedLocation.lat.toFixed(4)}, ${selectedLocation.lng.toFixed(4)}`,
        ...aiAnalysis,
        status: 'submitted',
        isOpen: true,
        timestamp: window.firebase.firestore.FieldValue.serverTimestamp(),
        timeOfComplaint: new Date().toISOString()
      };

      const db = window.firebase.firestore();
      const complaintRef = await db.collection("complaints").add(complaintData);

      // Update user profile with this complaint
      await db.collection("users").doc(user.uid).update({
        complaints: window.firebase.firestore.FieldValue.arrayUnion({
          complaintId: complaintRef.id,
          description: complaintDescription.trim(),
          location: profillocname,
          timestamp: new Date().toISOString()
        }),
        complaintLocations: window.firebase.firestore.FieldValue.arrayUnion(profillocname)
      });

      updateStatus(`Complaint submitted successfully! ID: ${complaintRef.id}`, 'success');
      
      setComplaintDescription('');
      setSelectedPhoto(null);
      setPhotoPreview(null);
      setLocationName('');
      setSelectedLocation(null);
      if (marker.current) {
        mapInstance.current.removeLayer(marker.current);
        marker.current = null;
      }

      setTimeout(async () => {
        await loadComplaints(user.uid);
        setCurrentView('status');
      }, 2000);

    } catch (error: any) {
      updateStatus(`Error: ${error.message}`, 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Use current location for complaint
  const useCurrentLocation = () => {
    if (!navigator.geolocation) {
      updateStatus('Geolocation not supported', 'error');
      return;
    }

    updateStatus('Getting your location...', 'info');
    
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude, longitude } = pos.coords;
        setSelectedLocation({ lat: latitude, lng: longitude });
        
        const name = await getLocationName(latitude, longitude);
        setLocationName(name);
        
        if (mapInstance.current) {
          const newLatLng = window.L.latLng(latitude, longitude);
          mapInstance.current.setView(newLatLng, 15);
          
          if (marker.current) {
            mapInstance.current.removeLayer(marker.current);
          }
          
          marker.current = window.L.marker(newLatLng).addTo(mapInstance.current);
          marker.current.bindPopup(`📍 ${name}`).openPopup();
        }
        updateStatus('Location updated successfully', 'success');
      },
      (error) => {
        updateStatus('Unable to get location', 'error');
      }
    );
  };

  // Toggle map type
  const toggleMapType = () => {
    if (!mapInstance.current) return;
    
    const newMapType = mapType === 'street' ? 'satellite' : 'street';
    setMapType(newMapType);
    
    if (mapType === 'street') {
      mapInstance.current.removeLayer(mapInstance.current.streetLayer);
      mapInstance.current.satelliteLayer.addTo(mapInstance.current);
    } else {
      mapInstance.current.removeLayer(mapInstance.current.satelliteLayer);
      mapInstance.current.streetLayer.addTo(mapInstance.current);
    }
  };

  // Logout
  const logout = () => {
    window.firebase.auth().signOut();
    setAuthState('loading');
  };

  // Effects for map initialization
  useEffect(() => {
    if (authState === 'profile') {
      setTimeout(initProfileMap, 100);
    }
  }, [authState, initProfileMap]);

  useEffect(() => {
    if (currentView === 'complaint' && authState === 'dashboard') {
      setTimeout(initComplaintMap, 100);
    }
  }, [currentView, authState, initComplaintMap]);

  // Render loading screen
  if (authState === 'loading') {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center">
        <div className="text-center animate-pulse">
          <Loader2 className="w-8 h-8 animate-spin mx-auto mb-4 text-black" />
          <h2 className="text-2xl font-semibold mb-2 text-black">Loading CivicPulse</h2>
          <p className="text-gray-600">Preparing your experience...</p>
        </div>
      </div>
    );
  }

  // Render login screen
  if (authState === 'login') {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center p-4">
        <div className="w-full max-w-md">
          <div className="text-center mb-8 animate-fade-in">
            <Phone className="w-16 h-16 mx-auto mb-4 text-black" />
            <h1 className="text-3xl font-bold text-black mb-2">CivicPulse</h1>
            <p className="text-gray-600">Phone OTP Authentication</p>
          </div>

          <div className="bg-gray-50 rounded-2xl p-6 border border-gray-200 shadow-lg animate-slide-up">
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-black mb-2">
                  Phone Number (10 digits)
                </label>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="Enter phone number"
                  maxLength={10}
                  className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-black focus:border-transparent transition-all duration-200 bg-white text-black"
                />
              </div>

              <div id="recaptcha-container"></div>

              <button
                onClick={sendOTP}
                className="w-full bg-black text-white py-3 rounded-lg font-medium hover:bg-gray-800 transition-all duration-200 transform hover:scale-[1.02] active:scale-[0.98]"
              >
                Send OTP
              </button>

              <div>
                <label className="block text-sm font-medium text-black mb-2">
                  Enter OTP
                </label>
                <input
                  type="text"
                  value={otp}
                  onChange={(e) => setOtp(e.target.value)}
                  placeholder="Enter OTP"
                  className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-black focus:border-transparent transition-all duration-200 bg-white text-black"
                />
              </div>

              <button
                onClick={verifyOTP}
                className="w-full bg-black text-white py-3 rounded-lg font-medium hover:bg-gray-800 transition-all duration-200 transform hover:scale-[1.02] active:scale-[0.98]"
              >
                Verify OTP
              </button>
            </div>
          </div>

          {status.message && (
            <div className={`mt-4 p-4 rounded-lg text-center animate-fade-in ${
              status.type === 'success' ? 'bg-green-100 text-green-800' :
              status.type === 'error' ? 'bg-red-100 text-red-800' :
              'bg-blue-100 text-blue-800'
            }`}>
              {status.message}
            </div>
          )}
        </div>
      </div>
    );
  }

  // Render profile setup
  if (authState === 'profile') {
    return (
      <div className="min-h-screen bg-white p-4">
        <div className="max-w-2xl mx-auto">
          <div className="text-center mb-8 animate-fade-in">
            <User className="w-16 h-16 mx-auto mb-4 text-black" />
            <h1 className="text-3xl font-bold text-black mb-2">Setup Profile</h1>
            <p className="text-gray-600">Complete your profile to continue</p>
          </div>

          <div className="bg-gray-50 rounded-2xl p-6 border border-gray-200 shadow-lg animate-slide-up">
            <div className="space-y-6">
              <div>
                <label className="block text-sm font-medium text-black mb-2">
                  Your Name
                </label>
                <input
                  type="text"
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  placeholder="Enter your full name"
                  className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-black focus:border-transparent transition-all duration-200 bg-white text-black"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-black mb-2">
                  Choose Your Location
                </label>
                <div 
                  ref={profileMapRef}
                  className="h-64 rounded-lg border border-gray-300 bg-gray-100"
                ></div>
                <button
                  onClick={useCurrentLocationForProfile}
                  className="mt-3 w-full bg-gray-800 text-white py-2 rounded-lg font-medium hover:bg-gray-700 transition-all duration-200 flex items-center justify-center gap-2"
                >
                  <MapPin className="w-4 h-4" />
                  Use My Current Location 
                </button>
                <div>
                  <h4>${profillocname}</h4>
                </div>
              </div>

              <button
                onClick={saveProfile}
                className="w-full bg-black text-white py-3 rounded-lg font-medium hover:bg-gray-800 transition-all duration-200 transform hover:scale-[1.02] active:scale-[0.98]"
              >
                Save Profile
              </button>
            </div>
          </div>

          {status.message && (
            <div className={`mt-4 p-4 rounded-lg text-center animate-fade-in ${
              status.type === 'success' ? 'bg-green-100 text-green-800' :
              status.type === 'error' ? 'bg-red-100 text-red-800' :
              'bg-blue-100 text-blue-800'
            }`}>
              {status.message}
            </div>
          )}
        </div>
      </div>
    );
  }

  // Render dashboard
  return (
    <div className="min-h-screen bg-white">
      {/* Header */}
      <header className="bg-black text-white p-4 shadow-lg">
        <div className="max-w-6xl mx-auto flex justify-between items-center">
          <div className="animate-fade-in">
            <h1 className="text-2xl font-bold flex items-center gap-2">
              <div className="w-8 h-8 bg-white text-black rounded-full flex items-center justify-center">
                <span className="text-sm font-bold">CP</span>
              </div>
              CivicPulse
            </h1>
            <p className="text-gray-300 text-sm">
              Welcome, {userProfile?.name || user?.phoneNumber}
            </p>
          </div>
          <button
            onClick={logout}
            className="flex items-center gap-2 bg-red-600 hover:bg-red-700 px-4 py-2 rounded-lg transition-all duration-200 transform hover:scale-105"
          >
            <LogOut className="w-4 h-4" />
            Logout
          </button>
        </div>
      </header>

      {/* Navigation */}
      <div className="bg-gray-100 border-b border-gray-200">
        <div className="max-w-6xl mx-auto px-4">
          <div className="flex">
            <button
              onClick={() => setCurrentView('status')}
              className={`px-6 py-4 font-medium transition-all duration-200 border-b-2 ${
                currentView === 'status'
                  ? 'border-black text-black bg-white'
                  : 'border-transparent text-gray-600 hover:text-black'
              }`}
            >
              <Eye className="w-4 h-4 inline mr-2" />
              View Status
            </button>
            <button
              onClick={() => setCurrentView('complaint')}
              className={`px-6 py-4 font-medium transition-all duration-200 border-b-2 ${
                currentView === 'complaint'
                  ? 'border-black text-black bg-white'
                  : 'border-transparent text-gray-600 hover:text-black'
              }`}
            >
              <Send className="w-4 h-4 inline mr-2" />
              New Complaint
            </button>
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="max-w-6xl mx-auto p-4">
        {currentView === 'status' ? (
          <div className="animate-fade-in">
            <div className="text-center mb-8">
              <AlertCircle className="w-16 h-16 mx-auto mb-4 text-black" />
              <h2 className="text-2xl font-bold text-black mb-2">Your Active Complaints</h2>
              <p className="text-gray-600">Track the status of your submitted issues</p>
            </div>

            {complaints.length === 0 ? (
              <div className="text-center py-12">
                <p className="text-gray-600 mb-4">No active complaints found</p>
                <button
                  onClick={() => setCurrentView('complaint')}
                  className="bg-black text-white px-6 py-3 rounded-lg hover:bg-gray-800 transition-all duration-200"
                >
                  Submit Your First Complaint
                </button>
              </div>
            ) : (
              <div className="grid gap-4">
                {complaints.map((complaint) => (
                  <div
                    key={complaint.id}
                    className="bg-gray-50 border border-gray-200 rounded-xl p-6 hover:shadow-lg transition-all duration-200 animate-slide-up"
                  >
                    <div className="flex gap-4">
                      {/* Main content area */}
                      <div className="flex-1">
                        <div className="flex justify-between items-start mb-4">
                          <div className="bg-white px-3 py-1 rounded-full text-sm font-mono text-gray-600 border border-gray-300">
                            ID: {complaint.id}
                          </div>
                          <div className="flex items-center gap-2">
                            <div className={`px-3 py-1 rounded-full text-sm font-medium ${
                              complaint.status === 'under-review' ? 'bg-green-100 text-green-800' :
                              complaint.status === 'reviewing' ? 'bg-yellow-100 text-yellow-800' :
                              'bg-blue-100 text-blue-800'
                            }`}>
                               {complaint.status === "under-review"
    ? "Manager is reviewing this complaint"
    : complaint.status === "submitted"
    ? "Submitted"
    : complaint.status.charAt(0).toUpperCase() + complaint.status.slice(1)}
                            </div>
                            <button
                              onClick={() => deleteComplaint(complaint.id, complaint.photoDeleteUrl)}
                              className="bg-red-500 hover:bg-red-600 text-white px-3 py-1 rounded-full text-sm font-medium transition-all duration-200 flex items-center gap-1"
                            >
                              🗑️ Delete
                            </button>
                          </div>
                        </div>
                        <div className="mb-3">
                          <h3 className="font-semibold text-gray-800 text-lg">
                            {complaint.synopsis || complaint.description.substring(0, 60) + '...'}
                          </h3>
                        </div>
                        <div className="space-y-2 text-sm">
                          <p><span className="font-medium text-black">Departments:</span> <span className="text-gray-700">{complaint.departments?.join(', ') || 'Municipality'}</span></p>
                          <p><span className="font-medium text-black">Criticality:</span> <span className="text-gray-700 capitalize">{complaint.criticality}</span></p>
                          <p><span className="font-medium text-black">Location:</span> <span className="text-gray-700">{complaint.locationName}</span></p>
                          <p><span className="font-medium text-black">Submitted:</span> <span className="text-gray-700">
                            {complaint.timeOfComplaint ? new Date(complaint.timeOfComplaint).toLocaleString() : 'Recently'}
                          </span></p>
                          <div className="pt-2">
                            <p className="text-gray-600 italic">{complaint.description}</p>
                          </div>
                        </div>
                      </div>
                      
                      {/* Image preview area */}
                      {complaint.photoUrl && (
                        <div className="w-32 flex-shrink-0">
                          <div className="text-xs font-medium text-gray-600 mb-2">Attached Image:</div>
                          <img
                            src={complaint.photoUrl}
                            alt="Complaint evidence"
                            className="w-full h-24 object-cover rounded-lg border border-gray-300 cursor-pointer hover:opacity-80 transition-opacity duration-200"
                            onClick={() => window.open(complaint.photoUrl, '_blank')}
                            onError={(e) => {
                              e.currentTarget.style.display = 'none';
                            }}
                          />
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="animate-fade-in">
            <div className="text-center mb-8">
              <Send className="w-16 h-16 mx-auto mb-4 text-black" />
              <h2 className="text-2xl font-bold text-black mb-2">Submit New Complaint</h2>
              <p className="text-gray-600">Report issues in your community</p>
            </div>

            <div className="bg-gray-50 border border-gray-200 rounded-2xl p-8 animate-slide-up">
              <div className="space-y-6">
                {/* Location Selection */}
                <div>
                  <h3 className="text-lg font-semibold text-black mb-3 flex items-center gap-2">
                    <MapPin className="w-5 h-5" />
                    Pin Issue Location
                  </h3>
                  <div className="flex gap-2 mb-3">
                    <button
                      onClick={toggleMapType}
                      className="px-4 py-2 bg-gray-800 text-white rounded-lg hover:bg-gray-700 transition-all duration-200 flex items-center gap-2"
                    >
                      {mapType === 'street' ? '🛰️ Satellite' : '🗺️ Street'}
                    </button>
                    <button
                      onClick={useCurrentLocation}
                      className="flex-1 bg-gray-800 text-white py-2 rounded-lg font-medium hover:bg-gray-700 transition-all duration-200 flex items-center justify-center gap-2"
                    >
                      <MapPin className="w-4 h-4" />
                      Use My Current Location
                    </button>
                  </div>
                  <div 
                    ref={mapRef}
                    className="h-80 rounded-lg border border-gray-300 bg-gray-100 mb-3"
                  ></div>
                  {locationName && (
                    <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 text-blue-800">
                      <div className="flex items-start gap-2">
                        <MapPin className="w-4 h-4 mt-0.5 flex-shrink-0" />
                        <div>
                          <p className="font-medium">Selected Location:</p>
                          <p className="text-sm">{locationName}</p>
                          {selectedLocation && (
                            <p className="text-xs text-blue-600 mt-1">
                              Coordinates: {selectedLocation.lat.toFixed(6)}, {selectedLocation.lng.toFixed(6)}
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Description */}
                <div>
                  <h3 className="text-lg font-semibold text-black mb-3">
                    Describe the Problem
                  </h3>
                  <textarea
                    value={complaintDescription}
                    onChange={(e) => setComplaintDescription(e.target.value)}
                    placeholder="Please describe the issue in detail..."
                    rows={5}
                    className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-black focus:border-transparent transition-all duration-200 bg-white text-black resize-none"
                  />
                </div>

                {/* Photo Upload */}
                <div>
                  <h3 className="text-lg font-semibold text-black mb-3 flex items-center gap-2">
                    <Camera className="w-5 h-5" />
                    Add Photo (Optional)
                  </h3>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handlePhotoSelect}
                    className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-black focus:border-transparent transition-all duration-200 bg-white text-black"
                  />
                  {photoPreview && (
                    <div className="mt-4 text-center">
                      <img
                        src={photoPreview}
                        alt="Preview"
                        className="max-w-48 max-h-48 mx-auto rounded-lg object-cover border border-gray-300"
                      />
                      <p className="text-sm text-gray-600 mt-2">Image preview</p>
                    </div>
                  )}
                </div>

                {/* Submit Button */}
                <button
                  onClick={submitComplaint}
                  disabled={isSubmitting}
                  className="w-full bg-black text-white py-4 rounded-lg font-medium hover:bg-gray-800 disabled:opacity-50 disabled:cursor-not-allowed transition-all duration-200 transform hover:scale-[1.02] active:scale-[0.98] flex items-center justify-center gap-2"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Submitting...
                    </>
                  ) : (
                    <>
                      <Upload className="w-4 h-4" />
                      Submit Complaint
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Status Message */}
      {status.message && (
        <div className="fixed bottom-4 right-4 animate-slide-up">
          <div className={`px-6 py-4 rounded-lg shadow-lg ${
            status.type === 'success' ? 'bg-green-600 text-white' :
            status.type === 'error' ? 'bg-red-600 text-white' :
            'bg-blue-600 text-white'
          }`}>
            <div className="flex items-center gap-2">
              {status.type === 'success' && <CheckCircle className="w-4 h-4" />}
              {status.type === 'error' && <AlertCircle className="w-4 h-4" />}
              {status.type === 'info' && <Loader2 className="w-4 h-4 animate-spin" />}
              {status.message}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default CivicPulseApp;