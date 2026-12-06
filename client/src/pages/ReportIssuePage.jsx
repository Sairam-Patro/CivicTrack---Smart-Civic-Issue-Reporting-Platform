import { useState, useRef, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { MapContainer, TileLayer, Marker, useMapEvents, useMap } from 'react-leaflet';
import L from 'leaflet';
import Navbar from '../components/Navbar';
import Footer from '../components/Footer';
import { Camera, MapPin, Tag, Upload, CheckCircle, Crosshair, Navigation } from 'lucide-react';

delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-shadow.png',
});

function MapRecenter({ lat, lng }) {
  const map = useMap();
  useEffect(() => {
    if (lat && lng) {
      map.setView([lat, lng], Math.max(map.getZoom(), 13));
    }
  }, [lat, lng, map]);
  return null;
}

function LocationPickerMarker({ position, onSelect }) {
  useMapEvents({
    click(e) {
      onSelect(Number(e.latlng.lat.toFixed(6)), Number(e.latlng.lng.toFixed(6)));
    },
  });
  return position ? <Marker position={position} /> : null;
}

const CATEGORIES = ['Potholes', 'Garbage', 'Streetlights', 'Drainage', 'Water Supply', 'Encroachments', 'Other'];
const PRIORITIES = ['Low', 'Medium', 'High'];

export default function ReportIssuePage() {
  const [form, setForm] = useState({
    title: '', description: '', category: '', priority: 'Medium',
    address: '', ward: '', state: 'Delhi', district: 'New Delhi', city: 'Delhi',
    lat: 28.6139, lng: 77.2090,
  });
  const [gpsStatus, setGpsStatus] = useState('idle'); // idle | locating | captured | denied
  const [gpsMessage, setGpsMessage] = useState('Click the map to pin exact location or capture GPS.');
  const [images, setImages] = useState([]);
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const fileRef = useRef();
  const navigate = useNavigate();

  const reverseGeocode = async (lat, lng) => {
    try {
      setGpsMessage(`Fetching address for (${lat}, ${lng})...`);
      const res = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&addressdetails=1`,
        { headers: { Accept: 'application/json' } }
      );
      if (!res.ok) throw new Error('Geocoding failed');
      const data = await res.json();
      const addr = data.address || {};

      const streetParts = [
        addr.house_number,
        addr.road || addr.pedestrian || addr.footway,
        addr.neighbourhood || addr.suburb || addr.residential || addr.quarter,
      ].filter(Boolean);

      const formattedAddress = streetParts.length > 0
        ? streetParts.join(', ')
        : (data.display_name ? data.display_name.split(',').slice(0, 3).join(',').trim() : `${lat}, ${lng}`);

      const city = addr.city || addr.town || addr.village || addr.municipality || '';
      const district = addr.state_district || addr.county || city || '';
      const state = addr.state || '';
      const ward = addr.suburb || addr.city_district || addr.quarter || '';

      setForm(f => ({
        ...f,
        lat,
        lng,
        address: formattedAddress || f.address,
        city: city || f.city,
        district: district || f.district,
        state: state || f.state,
        ward: ward || f.ward,
      }));
      setGpsMessage(`Location & address captured: ${formattedAddress}`);
    } catch {
      setGpsMessage(`Coordinates captured (${lat}, ${lng}). Enter address manually if needed.`);
    }
  };

  const captureGPS = () => {
    if (!navigator.geolocation) {
      setGpsStatus('denied');
      setGpsMessage('Browser geolocation is not supported. Please click on the map to pick location manually.');
      return;
    }
    setGpsStatus('locating');
    setGpsMessage('Requesting GPS coordinates...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        setForm(f => ({ ...f, lat, lng }));
        setGpsStatus('captured');
        reverseGeocode(lat, lng);
      },
      () => {
        setGpsStatus('denied');
        setGpsMessage('GPS permission denied or unavailable. Click anywhere on the map below to set location manually.');
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  useEffect(() => {
    captureGPS();
  }, []);

  function validate() {
    const e = {};
    if (!form.title.trim()) e.title = 'Title is required';
    if (!form.description.trim()) e.description = 'Description is required';
    if (!form.category) e.category = 'Select a category';
    if (!form.address.trim()) e.address = 'Location/address is required';
    return e;
  }

  function handleImages(e) {
    const files = Array.from(e.target.files || []);
    const previews = files.map(f => ({ file: f, url: URL.createObjectURL(f) }));
    setImages(prev => [...prev, ...previews].slice(0, 5));
  }

  async function handleSubmit(ev) {
    ev.preventDefault();
    const e = validate();
    if (Object.keys(e).length) { setErrors(e); return; }
    setErrors({});
    setLoading(true);
    try {
      const fd = new FormData();
      Object.entries(form).forEach(([k, v]) => fd.append(k, v));
      images.forEach(img => fd.append('images', img.file));
      const token = localStorage.getItem('ct_token');
      const res = await fetch('/api/issues', {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: fd,
      });
      if (!res.ok) {
        const d = await res.json();
        throw new Error(d.message || 'Failed to submit');
      }
      setSuccess(true);
      setTimeout(() => navigate('/map'), 2200);
    } catch (err) {
      setErrors({ global: err.message });
    } finally {
      setLoading(false);
    }
  }

  if (success) return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <Navbar />
      <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: '1rem', padding: '2rem' }}>
        <CheckCircle size={64} style={{ color: '#07845F' }} />
        <h2 style={{ fontWeight: 800, fontSize: '1.6rem', color: '#102544' }}>Issue Reported Successfully!</h2>
        <p style={{ color: '#5a6a7e' }}>Your issue is now live on the CivicTrack Map. Redirecting...</p>
        <Link to="/map" className="btn btn-green">View on Live Issue Map →</Link>
      </div>
      <Footer />
    </div>
  );

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <Navbar />
      <main style={{ flex: 1, background: '#FCFAF5', padding: '3rem 0' }}>
        <div className="container" style={{ maxWidth: '720px' }}>
          <div style={{ marginBottom: '2rem' }}>
            <h1 style={{ fontWeight: 800, fontSize: '2rem', color: '#102544', marginBottom: '0.35rem' }}>Report a Civic Issue</h1>
            <p style={{ color: '#5a6a7e' }}>Provide details so authorities can address the issue quickly.</p>
          </div>

          {errors.global && <div style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: '10px', padding: '0.9rem 1rem', color: '#dc2626', fontSize: '0.875rem', marginBottom: '1.5rem' }}>{errors.global}</div>}

          <form onSubmit={handleSubmit}>
            <div className="card" style={{ marginBottom: '1.5rem' }}>
              <h3 style={{ fontWeight: 700, color: '#102544', marginBottom: '1.25rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Tag size={18} style={{ color: '#07845F' }} /> Basic Details
              </h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                <div>
                  <label style={{ fontSize: '0.85rem', fontWeight: 600, color: '#102544', display: 'block', marginBottom: '0.35rem' }}>Issue Title *</label>
                  <input value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))}
                    placeholder="e.g. Pothole on Main Road near Park"
                    style={{ width: '100%', border: `1.5px solid ${errors.title ? '#ef4444' : '#e2e8f0'}`, borderRadius: '10px', padding: '0.7rem 0.9rem', fontSize: '0.9rem', fontFamily: 'Inter,sans-serif', outline: 'none', color: '#102544' }} />
                  {errors.title && <span style={{ fontSize: '0.76rem', color: '#ef4444' }}>{errors.title}</span>}
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                  <div>
                    <label style={{ fontSize: '0.85rem', fontWeight: 600, color: '#102544', display: 'block', marginBottom: '0.35rem' }}>Category *</label>
                    <select value={form.category} onChange={e => setForm(f => ({ ...f, category: e.target.value }))}
                      style={{ width: '100%', border: `1.5px solid ${errors.category ? '#ef4444' : '#e2e8f0'}`, borderRadius: '10px', padding: '0.7rem 0.9rem', fontSize: '0.9rem', fontFamily: 'Inter,sans-serif', outline: 'none', color: '#102544', background: '#fff' }}>
                      <option value="">Select category</option>
                      {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
                    </select>
                    {errors.category && <span style={{ fontSize: '0.76rem', color: '#ef4444' }}>{errors.category}</span>}
                  </div>
                  <div>
                    <label style={{ fontSize: '0.85rem', fontWeight: 600, color: '#102544', display: 'block', marginBottom: '0.35rem' }}>Priority</label>
                    <select value={form.priority} onChange={e => setForm(f => ({ ...f, priority: e.target.value }))}
                      style={{ width: '100%', border: '1.5px solid #e2e8f0', borderRadius: '10px', padding: '0.7rem 0.9rem', fontSize: '0.9rem', fontFamily: 'Inter,sans-serif', outline: 'none', color: '#102544', background: '#fff' }}>
                      {PRIORITIES.map(p => <option key={p} value={p}>{p}</option>)}
                    </select>
                  </div>
                </div>

                <div>
                  <label style={{ fontSize: '0.85rem', fontWeight: 600, color: '#102544', display: 'block', marginBottom: '0.35rem' }}>Description *</label>
                  <textarea value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
                    rows={4} placeholder="Describe the issue in detail..."
                    style={{ width: '100%', border: `1.5px solid ${errors.description ? '#ef4444' : '#e2e8f0'}`, borderRadius: '10px', padding: '0.7rem 0.9rem', fontSize: '0.9rem', fontFamily: 'Inter,sans-serif', outline: 'none', color: '#102544', resize: 'vertical' }} />
                  {errors.description && <span style={{ fontSize: '0.76rem', color: '#ef4444' }}>{errors.description}</span>}
                </div>
              </div>
            </div>

            {/* Location */}
            <div className="card" style={{ marginBottom: '1.5rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1rem' }}>
                <h3 style={{ fontWeight: 700, color: '#102544', display: 'flex', alignItems: 'center', gap: '0.5rem', margin: 0 }}>
                  <MapPin size={18} style={{ color: '#07845F' }} /> Location & GPS Pin
                </h3>
                <button
                  type="button"
                  onClick={captureGPS}
                  style={{
                    display: 'inline-flex', alignItems: 'center', gap: '0.4rem',
                    padding: '0.45rem 0.9rem', borderRadius: '8px',
                    background: '#f0fdf4', border: '1.5px solid #07845F',
                    color: '#07845F', fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer',
                  }}
                >
                  <Crosshair size={14} />
                  {gpsStatus === 'locating' ? 'Locating...' : 'Use My GPS Location'}
                </button>
              </div>

              <div style={{
                padding: '0.6rem 0.85rem', borderRadius: '8px', marginBottom: '1rem',
                fontSize: '0.8rem', fontWeight: 500,
                background: gpsStatus === 'captured' ? '#f0fdf4' : gpsStatus === 'denied' ? '#fff7ed' : '#f8fafc',
                color: gpsStatus === 'captured' ? '#15803d' : gpsStatus === 'denied' ? '#c2410c' : '#475569',
                border: `1px solid ${gpsStatus === 'captured' ? '#bbf7d0' : gpsStatus === 'denied' ? '#fed7aa' : '#e2e8f0'}`,
                display: 'flex', alignItems: 'center', gap: '0.45rem',
              }}>
                <Navigation size={14} />
                <span>{gpsMessage}</span>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                <div>
                  <label style={{ fontSize: '0.85rem', fontWeight: 600, color: '#102544', display: 'block', marginBottom: '0.35rem' }}>Address / Landmark *</label>
                  <input value={form.address} onChange={e => setForm(f => ({ ...f, address: e.target.value }))}
                    placeholder="e.g. Near Gandhi Park, MG Road"
                    style={{ width: '100%', border: `1.5px solid ${errors.address ? '#ef4444' : '#e2e8f0'}`, borderRadius: '10px', padding: '0.7rem 0.9rem', fontSize: '0.9rem', fontFamily: 'Inter,sans-serif', outline: 'none', color: '#102544' }} />
                  {errors.address && <span style={{ fontSize: '0.76rem', color: '#ef4444' }}>{errors.address}</span>}
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                  <div>
                    <label style={{ fontSize: '0.85rem', fontWeight: 600, color: '#102544', display: 'block', marginBottom: '0.35rem' }}>Ward / Panchayat</label>
                    <input value={form.ward} onChange={e => setForm(f => ({ ...f, ward: e.target.value }))}
                      placeholder="e.g. Ward No. 12"
                      style={{ width: '100%', border: '1.5px solid #e2e8f0', borderRadius: '10px', padding: '0.7rem 0.9rem', fontSize: '0.9rem', fontFamily: 'Inter,sans-serif', outline: 'none', color: '#102544' }} />
                  </div>
                  <div>
                    <label style={{ fontSize: '0.85rem', fontWeight: 600, color: '#102544', display: 'block', marginBottom: '0.35rem' }}>City / Town</label>
                    <input value={form.city} onChange={e => setForm(f => ({ ...f, city: e.target.value }))}
                      placeholder="e.g. New Delhi"
                      style={{ width: '100%', border: '1.5px solid #e2e8f0', borderRadius: '10px', padding: '0.7rem 0.9rem', fontSize: '0.9rem', fontFamily: 'Inter,sans-serif', outline: 'none', color: '#102544' }} />
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                  <div>
                    <label style={{ fontSize: '0.85rem', fontWeight: 600, color: '#102544', display: 'block', marginBottom: '0.35rem' }}>State / UT</label>
                    <input value={form.state} onChange={e => setForm(f => ({ ...f, state: e.target.value }))}
                      placeholder="e.g. Delhi"
                      style={{ width: '100%', border: '1.5px solid #e2e8f0', borderRadius: '10px', padding: '0.7rem 0.9rem', fontSize: '0.9rem', fontFamily: 'Inter,sans-serif', outline: 'none', color: '#102544' }} />
                  </div>
                  <div>
                    <label style={{ fontSize: '0.85rem', fontWeight: 600, color: '#102544', display: 'block', marginBottom: '0.35rem' }}>District</label>
                    <input value={form.district} onChange={e => setForm(f => ({ ...f, district: e.target.value }))}
                      placeholder="e.g. New Delhi"
                      style={{ width: '100%', border: '1.5px solid #e2e8f0', borderRadius: '10px', padding: '0.7rem 0.9rem', fontSize: '0.9rem', fontFamily: 'Inter,sans-serif', outline: 'none', color: '#102544' }} />
                  </div>
                </div>

                {/* Interactive Map Pin Picker */}
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem' }}>
                    <label style={{ fontSize: '0.85rem', fontWeight: 600, color: '#102544' }}>
                      Pin Exact Location on Map (Click to move pin)
                    </label>
                    <span style={{ fontSize: '0.75rem', fontFamily: 'monospace', color: '#07845F', fontWeight: 700 }}>
                      {form.lat}, {form.lng}
                    </span>
                  </div>
                  <div style={{ height: '240px', borderRadius: '12px', overflow: 'hidden', border: '1.5px solid #e2e8f0' }}>
                    <MapContainer center={[form.lat, form.lng]} zoom={13} style={{ width: '100%', height: '100%' }} scrollWheelZoom>
                      <TileLayer attribution='&copy; OpenStreetMap' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
                      <MapRecenter lat={form.lat} lng={form.lng} />
                      <LocationPickerMarker
                        position={[form.lat, form.lng]}
                        onSelect={(lat, lng) => {
                          setForm(f => ({ ...f, lat, lng }));
                          setGpsStatus('captured');
                          reverseGeocode(lat, lng);
                        }}
                      />
                    </MapContainer>
                  </div>
                </div>
              </div>
            </div>

            {/* Images */}
            <div className="card" style={{ marginBottom: '1.5rem' }}>
              <h3 style={{ fontWeight: 700, color: '#102544', marginBottom: '1.25rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Camera size={18} style={{ color: '#07845F' }} /> Photos (Optional, up to 5)
              </h3>
              <input ref={fileRef} type="file" accept="image/*" multiple onChange={handleImages} style={{ display: 'none' }} />
              {images.length > 0 && (
                <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
                  {images.map((img, i) => (
                    <div key={i} style={{ position: 'relative', width: '80px', height: '80px' }}>
                      <img src={img.url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: '10px' }} />
                      <button type="button" onClick={() => setImages(prev => prev.filter((_, j) => j !== i))}
                        style={{ position: 'absolute', top: '-6px', right: '-6px', width: '20px', height: '20px', borderRadius: '50%', background: '#ef4444', color: '#fff', border: 'none', cursor: 'pointer', fontSize: '0.7rem', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        ✕
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <button type="button" onClick={() => fileRef.current?.click()}
                style={{ border: '2px dashed #e2e8f0', borderRadius: '12px', padding: '1.5rem', width: '100%', background: '#f8fafc', cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.5rem', color: '#5a6a7e' }}>
                <Upload size={24} />
                <span style={{ fontSize: '0.875rem', fontWeight: 500 }}>Click to upload photos</span>
              </button>
            </div>

            <button type="submit" disabled={loading} className="btn btn-primary" style={{ width: '100%', justifyContent: 'center', padding: '1rem', fontSize: '1.05rem' }}>
              {loading ? 'Submitting...' : '📤 Submit Issue Report'}
            </button>
          </form>
        </div>
      </main>
      <Footer />
    </div>
  );
}
