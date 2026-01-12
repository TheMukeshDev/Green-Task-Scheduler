import React, { useState, useEffect, useMemo } from 'react';
import { 
  Zap, 
  Clock, 
  Settings, 
  RefreshCw, 
  MapPin, 
  AlertTriangle, 
  CheckCircle, 
  Info,
  Globe,
  Leaf,
  BarChart3
} from 'lucide-react';

const Card = ({ children, className = "" }) => (
  <div className={`bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden ${className}`}>
    {children}
  </div>
);

const Badge = ({ children, type = "neutral" }) => {
  const colors = {
    success: "bg-emerald-100 text-emerald-800 border-emerald-200",
    warning: "bg-amber-100 text-amber-800 border-amber-200",
    danger: "bg-rose-100 text-rose-800 border-rose-200",
    neutral: "bg-slate-100 text-slate-800 border-slate-200",
    info: "bg-blue-100 text-blue-800 border-blue-200"
  };
  return (
    <span className={`px-2.5 py-0.5 rounded-full text-xs font-medium border ${colors[type] || colors.neutral}`}>
      {children}
    </span>
  );
};

export default function GreenTaskScheduler() {
  const [mode, setMode] = useState('uk'); // 'uk', 'global', 'mock'
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [data, setData] = useState(null);
  const [forecast, setForecast] = useState([]);
  const [apiKey, setApiKey] = useState('');
  const [userLat, setUserLat] = useState('');
  const [userLon, setUserLon] = useState('');
  const [showSettings, setShowSettings] = useState(false);

  // --- API Handlers ---

  const fetchUKData = async () => {
    setLoading(true);
    setError(null);
    try {
      // Fetch current intensity
      const currentRes = await fetch('https://api.carbonintensity.org.uk/intensity');
      if (!currentRes.ok) throw new Error('Failed to fetch UK current data');
      const currentJson = await currentRes.json();
      
      // Fetch forecast (next 24h roughly)
      // The UK API returns 30-min intervals. We'll grab the forward looking ones.
      const now = new Date().toISOString();
      const forecastRes = await fetch(`https://api.carbonintensity.org.uk/intensity/${now}/fw24h`);
      if (!forecastRes.ok) throw new Error('Failed to fetch UK forecast');
      const forecastJson = await forecastRes.json();

      setData({
        intensity: currentJson.data[0].intensity.actual,
        index: currentJson.data[0].intensity.index,
        location: 'United Kingdom (National Grid)',
        unit: 'gCO₂/kWh',
        updated: currentJson.data[0].from
      });

      // Process forecast
      const processedForecast = forecastJson.data.map(item => ({
        time: item.from,
        intensity: item.intensity.forecast,
        index: item.intensity.index
      }));
      setForecast(processedForecast);
      setMode('uk');

    } catch (err) {
      setError(err.message);
      // Fallback to mock if API fails (e.g., rate limit)
      if (mode === 'uk') handleMockData(); 
    } finally {
      setLoading(false);
    }
  };

  const fetchGlobalData = async () => {
    if (!apiKey) {
      setError("Please enter an Electricity Maps API Key in settings.");
      setShowSettings(true);
      return;
    }
    if (!userLat || !userLon) {
       setError("Please enter Latitude/Longitude or use 'Detect Location'.");
       setShowSettings(true);
       return;
    }

    setLoading(true);
    setError(null);
    
    // NOTE: Electricity Maps public API does not officially support CORS for browser requests.
    // In a real production app, this would route through a backend proxy.
    // We will attempt a direct fetch, but if it fails, we catch it.
    
    try {
      const headers = { 'auth-token': apiKey };
      
      // Fetch Live
      const liveRes = await fetch(`https://api.electricitymap.org/v3/carbon-intensity/latest?lat=${userLat}&lon=${userLon}`, { headers });
      
      // Handle CORS or Auth errors specifically
      if (liveRes.status === 401 || liveRes.status === 403) throw new Error("Invalid API Key");
      if (!liveRes.ok) throw new Error(`API Error: ${liveRes.statusText} (Note: Browser CORS may block this API directly)`);
      
      const liveJson = await liveRes.json();

      // Fetch Forecast (if available on plan)
      // Note: Forecast endpoint might be restricted on free plans, so we handle gracefully
      let forecastData = [];
      try {
        const forecastRes = await fetch(`https://api.electricitymap.org/v3/carbon-intensity/forecast?lat=${userLat}&lon=${userLon}`, { headers });
        if (forecastRes.ok) {
           const forecastJson = await forecastRes.json();
           forecastData = forecastJson.forecast.map(item => ({
             time: item.datetime,
             intensity: item.carbonIntensity,
             index: 'unknown' 
           }));
        }
      } catch (e) {
        console.warn("Forecast fetch failed (likely plan restriction)", e);
      }

      setData({
        intensity: liveJson.carbonIntensity,
        index: 'derived', // Electricity maps gives raw numbers, we can derive index
        location: liveJson.zone || `${userLat}, ${userLon}`,
        unit: 'gCO₂eq/kWh',
        updated: liveJson.updatedAt || new Date().toISOString()
      });
      setForecast(forecastData);
      setMode('global');

    } catch (err) {
      console.error(err);
      setError(err.message + ". Try using the UK mode or Mock mode if CORS is blocking you.");
    } finally {
      setLoading(false);
    }
  };

  const handleMockData = () => {
    setLoading(true);
    setTimeout(() => {
      setData({
        intensity: 245,
        index: 'moderate',
        location: 'Demo Region (Mock Data)',
        unit: 'gCO₂/kWh',
        updated: new Date().toISOString()
      });
      
      // Generate 24h mock forecast
      const mockForecast = [];
      const now = new Date();
      for (let i = 0; i < 24; i++) {
        const time = new Date(now);
        time.setHours(time.getHours() + i);
        // Create a fake curve: high in day, low at night
        const hour = time.getHours();
        let val = 200;
        if (hour >= 8 && hour <= 20) val += 150 + Math.random() * 50; // Day peak
        else val -= 50 + Math.random() * 30; // Night dip
        
        mockForecast.push({
          time: time.toISOString(),
          intensity: Math.round(val),
          index: val > 300 ? 'high' : val > 150 ? 'moderate' : 'low'
        });
      }
      setForecast(mockForecast);
      setLoading(false);
      setMode('mock');
      setError(null);
    }, 800);
  };

  // --- Helpers ---

  const detectLocation = () => {
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          setUserLat(position.coords.latitude.toFixed(4));
          setUserLon(position.coords.longitude.toFixed(4));
        },
        () => alert("Unable to retrieve your location")
      );
    } else {
      alert("Geolocation not supported");
    }
  };

  const getBestTime = useMemo(() => {
    if (!forecast || forecast.length === 0) return null;
    // Find absolute minimum
    const min = forecast.reduce((prev, curr) => prev.intensity < curr.intensity ? prev : curr);
    // Calculate savings vs now
    const currentIntensity = data?.intensity || 0;
    const savings = currentIntensity > 0 ? Math.round(((currentIntensity - min.intensity) / currentIntensity) * 100) : 0;
    
    return { ...min, savings: savings > 0 ? savings : 0 };
  }, [forecast, data]);

  // Initial load
  useEffect(() => {
    fetchUKData();
  }, []);

  const getIntensityColor = (val) => {
    if (val < 100) return 'text-emerald-600';
    if (val < 250) return 'text-amber-600';
    return 'text-rose-600';
  };
  
  const getIntensityBg = (val) => {
    if (val < 100) return 'bg-emerald-500';
    if (val < 250) return 'bg-amber-500';
    return 'bg-rose-500';
  };

  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900 p-4 md:p-8">
      <div className="max-w-4xl mx-auto space-y-6">
        
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold flex items-center gap-2 text-slate-800">
              <Leaf className="w-8 h-8 text-emerald-500" />
              Green Task Scheduler
            </h1>
            <p className="text-slate-500 mt-1">Optimize your code execution for the lowest carbon footprint.</p>
          </div>
          <div className="flex items-center gap-2">
            <button 
              onClick={() => setShowSettings(!showSettings)}
              className="p-2 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors text-slate-600"
            >
              <Settings className="w-5 h-5" />
            </button>
            <button 
              onClick={() => mode === 'uk' ? fetchUKData() : mode === 'global' ? fetchGlobalData() : handleMockData()}
              className="flex items-center gap-2 px-4 py-2 bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>

        {/* Error Banner */}
        {error && (
          <div className="bg-rose-50 border border-rose-200 text-rose-800 p-4 rounded-xl flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
            <div>
              <p className="font-medium">Something went wrong</p>
              <p className="text-sm opacity-90">{error}</p>
            </div>
          </div>
        )}

        {/* Settings Panel */}
        {showSettings && (
          <Card className="animate-in fade-in slide-in-from-top-4 duration-200">
            <div className="p-6 bg-slate-50 border-b border-slate-200">
              <h2 className="font-semibold text-lg mb-4">Configuration</h2>
              
              <div className="space-y-6">
                {/* Mode Selection */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <button 
                    onClick={() => { setMode('uk'); fetchUKData(); }}
                    className={`p-4 rounded-lg border text-left transition-all ${mode === 'uk' ? 'bg-white border-emerald-500 ring-2 ring-emerald-500/20' : 'bg-slate-100 border-transparent opacity-70 hover:opacity-100'}`}
                  >
                    <div className="font-semibold flex items-center gap-2">🇬🇧 UK Open Data</div>
                    <div className="text-sm text-slate-500 mt-1">Free, reliable, no key required. Best for testing.</div>
                  </button>
                  
                  <button 
                    onClick={() => setMode('global')}
                    className={`p-4 rounded-lg border text-left transition-all ${mode === 'global' ? 'bg-white border-blue-500 ring-2 ring-blue-500/20' : 'bg-slate-100 border-transparent opacity-70 hover:opacity-100'}`}
                  >
                    <div className="font-semibold flex items-center gap-2"><Globe className="w-4 h-4"/> Electricity Maps</div>
                    <div className="text-sm text-slate-500 mt-1">Global coverage. Requires API Key.</div>
                  </button>

                  <button 
                    onClick={handleMockData}
                    className={`p-4 rounded-lg border text-left transition-all ${mode === 'mock' ? 'bg-white border-purple-500 ring-2 ring-purple-500/20' : 'bg-slate-100 border-transparent opacity-70 hover:opacity-100'}`}
                  >
                    <div className="font-semibold flex items-center gap-2">🧪 Demo Mode</div>
                    <div className="text-sm text-slate-500 mt-1">Simulated data to test the UI features.</div>
                  </button>
                </div>

                {/* Electricity Maps Config */}
                {mode === 'global' && (
                  <div className="bg-white p-4 rounded-lg border border-slate-200 space-y-4">
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">Electricity Maps API Key</label>
                      <input 
                        type="password" 
                        value={apiKey}
                        onChange={(e) => setApiKey(e.target.value)}
                        placeholder="Enter your API key"
                        className="w-full p-2 border border-slate-300 rounded-md focus:ring-2 focus:ring-blue-500 outline-none"
                      />
                      <p className="text-xs text-slate-500 mt-1">
                        Note: Browser CORS may block direct requests. 
                        <a href="https://api-portal.electricitymaps.com/" target="_blank" className="text-blue-600 hover:underline ml-1">Get a key</a>
                      </p>
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="block text-sm font-medium text-slate-700 mb-1">Latitude</label>
                        <input 
                          type="text" 
                          value={userLat}
                          onChange={(e) => setUserLat(e.target.value)}
                          className="w-full p-2 border border-slate-300 rounded-md"
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-700 mb-1">Longitude</label>
                        <input 
                          type="text" 
                          value={userLon}
                          onChange={(e) => setUserLon(e.target.value)}
                          className="w-full p-2 border border-slate-300 rounded-md"
                        />
                      </div>
                    </div>
                    <button 
                      onClick={detectLocation}
                      className="text-sm text-blue-600 hover:text-blue-800 flex items-center gap-1 font-medium"
                    >
                      <MapPin className="w-3 h-3" /> Use my current location
                    </button>
                    
                    <button onClick={fetchGlobalData} className="w-full py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 font-medium">
                      Load Global Data
                    </button>
                  </div>
                )}
              </div>
            </div>
          </Card>
        )}

        {loading && !data && (
           <div className="py-20 text-center">
             <RefreshCw className="w-10 h-10 animate-spin text-slate-300 mx-auto mb-4" />
             <p className="text-slate-500">Connecting to the grid...</p>
           </div>
        )}

        {!loading && data && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            
            {/* Current Status Card */}
            <Card className="p-6 md:p-8 flex flex-col justify-between relative overflow-hidden">
              <div className="relative z-10">
                <div className="flex items-center gap-2 mb-2">
                  <Badge type={data.intensity < 150 ? 'success' : data.intensity < 300 ? 'warning' : 'danger'}>
                    LIVE STATUS
                  </Badge>
                  <span className="text-sm text-slate-500 flex items-center gap-1">
                    <MapPin className="w-3 h-3" /> {data.location}
                  </span>
                </div>
                
                <div className="mt-4">
                  <span className={`text-6xl font-bold tracking-tight ${getIntensityColor(data.intensity)}`}>
                    {data.intensity}
                  </span>
                  <span className="text-xl text-slate-400 font-medium ml-2">{data.unit}</span>
                </div>
                
                <p className="mt-4 text-slate-600">
                  Current Carbon Intensity is 
                  <strong className="mx-1">
                    {data.intensity < 150 ? 'Low' : data.intensity < 300 ? 'Moderate' : 'High'}
                  </strong>.
                  {data.intensity < 150 
                    ? " Great time to run heavy code!" 
                    : " Consider delaying non-urgent tasks."}
                </p>
              </div>
              
              {/* Background accent */}
              <div className={`absolute top-0 right-0 w-64 h-64 opacity-5 rounded-full blur-3xl -mr-16 -mt-16 ${getIntensityBg(data.intensity)}`}></div>
            </Card>

            {/* Recommendation Card */}
            <Card className="p-6 md:p-8 bg-gradient-to-br from-slate-900 to-slate-800 text-white">
              <h3 className="text-lg font-semibold flex items-center gap-2 text-slate-200">
                <Clock className="w-5 h-5 text-blue-400" />
                Smart Recommendation
              </h3>

              {getBestTime ? (
                <div className="mt-6">
                  <div className="text-sm text-slate-400 mb-1">Best time to run heavy tasks</div>
                  <div className="text-3xl font-bold text-white mb-2">
                    {new Date(getBestTime.time).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                    <span className="text-sm font-normal text-slate-400 ml-2">
                       ({new Date(getBestTime.time).toLocaleDateString()})
                    </span>
                  </div>
                  
                  {getBestTime.savings > 0 ? (
                    <div className="inline-flex items-center gap-2 bg-emerald-500/20 text-emerald-300 px-3 py-1.5 rounded-lg border border-emerald-500/30 text-sm font-medium">
                      <CheckCircle className="w-4 h-4" />
                      Save ~{getBestTime.savings}% carbon vs now
                    </div>
                  ) : (
                    <div className="inline-flex items-center gap-2 bg-blue-500/20 text-blue-300 px-3 py-1.5 rounded-lg border border-blue-500/30 text-sm font-medium">
                      <CheckCircle className="w-4 h-4" />
                      Now is the best time!
                    </div>
                  )}

                  <p className="mt-4 text-slate-400 text-sm leading-relaxed">
                    Scheduling your heavy computations (like ML training or data processing) for this window significantly reduces your software's carbon footprint.
                  </p>
                </div>
              ) : (
                <div className="mt-6 text-slate-400">
                  No forecast data available to make a recommendation.
                </div>
              )}
            </Card>
            
            {/* Forecast Chart */}
            <Card className="md:col-span-2 p-6">
              <h3 className="text-lg font-semibold mb-6 flex items-center gap-2">
                <BarChart3 className="w-5 h-5 text-slate-400" />
                24-Hour Forecast
              </h3>
              
              <div className="h-64 flex items-end justify-between gap-1 w-full">
                {forecast.length > 0 ? (
                  forecast.slice(0, 24).map((item, i) => {
                    const height = Math.min(100, (item.intensity / 400) * 100);
                    const isBest = getBestTime && item.time === getBestTime.time;
                    const date = new Date(item.time);
                    
                    return (
                      <div key={i} className="flex-1 flex flex-col items-center group relative">
                        {/* Tooltip */}
                        <div className="absolute bottom-full mb-2 opacity-0 group-hover:opacity-100 transition-opacity bg-slate-900 text-white text-xs p-2 rounded pointer-events-none whitespace-nowrap z-20">
                          {date.toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}: {item.intensity} {data.unit}
                        </div>
                        
                        {/* Bar */}
                        <div 
                          className={`w-full max-w-[20px] rounded-t-sm transition-all relative ${isBest ? 'bg-emerald-500' : 'bg-slate-300 group-hover:bg-blue-400'}`}
                          style={{ height: `${Math.max(10, height)}%` }}
                        >
                          {isBest && (
                            <div className="absolute -top-6 left-1/2 -translate-x-1/2 text-emerald-600">
                              <CheckCircle className="w-4 h-4 bg-white rounded-full" />
                            </div>
                          )}
                        </div>
                        
                        {/* Label */}
                        {i % 4 === 0 && (
                          <div className="text-[10px] text-slate-400 mt-2 rotate-0 truncate w-full text-center">
                            {date.getHours()}:00
                          </div>
                        )}
                      </div>
                    );
                  })
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-slate-400">
                    Forecast data unavailable for this region.
                  </div>
                )}
              </div>
            </Card>
          </div>
        )}

        {/* Footer / Educational Info */}
        <div className="border-t border-slate-200 pt-6 mt-8">
          <div className="flex flex-col md:flex-row gap-6 text-sm text-slate-600">
            <div className="flex-1">
              <h4 className="font-semibold text-slate-900 mb-2 flex items-center gap-2">
                <Info className="w-4 h-4" /> What is Carbon Intensity?
              </h4>
              <p>
                Carbon intensity measures how many grams of Carbon Dioxide (gCO₂eq) are released to produce 1 kilowatt-hour (kWh) of electricity. 
                Lower numbers mean the grid is powered by cleaner sources like wind, solar, or nuclear.
              </p>
            </div>
            <div className="flex-1">
              <h4 className="font-semibold text-slate-900 mb-2">Why does time matter?</h4>
              <p>
                The grid's mix changes constantly. At night or on windy days, renewable energy might be wasted if not used. 
                By "shifting" your compute tasks to these times, you use cleaner energy without changing your hardware.
              </p>
            </div>
          </div>
          <div className="mt-8 text-center text-xs text-slate-400">
            Data provided by UK National Grid ESO (Open) & Electricity Maps (Global). <br/>
            Built with the Green Software Foundation principles in mind.
          </div>
        </div>
      </div>
    </div>
  );
}
