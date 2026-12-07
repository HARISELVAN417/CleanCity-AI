import { useEffect, useState } from 'react';
import { CalendarDays, TrendingUp } from 'lucide-react';
import EmptyState from '../components/EmptyState.jsx';
import PageHeader from '../components/PageHeader.jsx';
import { forecastService } from '../services/municipalServices.js';

const SEVEN_DAYS = ['Day 1', 'Day 2', 'Day 3', 'Day 4', 'Day 5', 'Day 6', 'Day 7'];

export default function CleaningForecastPage() {
  const [forecastState, setForecastState] = useState({
    connected: false,
    areaForecasts: [],
    dailyForecast: [],
    summary: null,
    message:
      'Forecast data will appear once connected to the backend AI forecasting service.',
  });
  const [priorityFilter, setPriorityFilter] = useState('All');
  const [areaSearch, setAreaSearch] = useState('');

  useEffect(() => {
    let active = true;
    async function loadForecast() {
      const result = await forecastService.getSevenDayForecast({
        priority: priorityFilter,
        area: areaSearch,
      });
      if (active) {
        setForecastState(result);
      }
    }
    loadForecast();
    return () => {
      active = false;
    };
  }, [priorityFilter, areaSearch]);

  const filteredAreas = (forecastState.areaForecasts || []).filter((item) => {
    const matchesPriority =
      priorityFilter === 'All' || item.priority === priorityFilter;
    const matchesArea =
      !areaSearch.trim() ||
      item.areaName?.toLowerCase().includes(areaSearch.trim().toLowerCase());
    return matchesPriority && matchesArea;
  });

  return (
    <div>
      <PageHeader
        title="Cleaning Forecast"
        subtitle="Seven-day area-wise sanitation forecast and cleaning priority overview"
      />

      {/* Seven-Day Forecast Slots */}
      <div className="cc-card mb-4">
        <div className="cc-card-header">
          <h2 className="h6 fw-semibold mb-0">Seven-Day Forecast Display</h2>
          <span className="text-secondary small">
            {forecastState.connected ? 'Synced' : 'Backend not connected'}
          </span>
        </div>
        <div className="cc-card-body">
          <div className="row g-2">
            {SEVEN_DAYS.map((dayLabel, index) => {
              const dayData = forecastState.dailyForecast?.[index];
              return (
                <div key={dayLabel} className="col-6 col-md-4 col-lg">
                  <div className="cc-forecast-day-card">
                    <div className="small text-secondary fw-medium mb-1">
                      {dayLabel}
                    </div>
                    <div className="h5 fw-bold cc-tabular mb-1">
                      {dayData ? dayData.workload : '--'}
                    </div>
                    <div className="text-secondary" style={{ fontSize: '0.75rem' }}>
                      {dayData ? dayData.priority : 'Awaiting forecast'}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Forecast Summary & Priority Controls */}
      <div className="row g-4 mb-4">
        <div className="col-12 col-lg-6">
          <div className="cc-card h-100">
            <div className="cc-card-header">
              <h2 className="h6 fw-semibold mb-0">Forecast Summary</h2>
            </div>
            <div className="cc-card-body">
              {forecastState.summary ? (
                <p className="mb-0">{forecastState.summary}</p>
              ) : (
                <EmptyState
                  icon={TrendingUp}
                  title="No forecast summary available"
                  description={forecastState.message}
                />
              )}
            </div>
          </div>
        </div>

        <div className="col-12 col-lg-6">
          <div className="cc-card h-100">
            <div className="cc-card-header">
              <h2 className="h6 fw-semibold mb-0">Cleaning Priority Filter</h2>
            </div>
            <div className="cc-card-body">
              <div className="mb-3">
                <label htmlFor="fc-area-search" className="form-label small fw-medium">
                  Filter by Area
                </label>
                <input
                  id="fc-area-search"
                  type="text"
                  className="form-control"
                  placeholder="Enter area name..."
                  value={areaSearch}
                  onChange={(event) => setAreaSearch(event.target.value)}
                />
              </div>

              <div>
                <label className="form-label small fw-medium d-block">
                  Cleaning Priority
                </label>
                <div className="cc-filter-tabs" role="tablist">
                  {['All', 'High', 'Medium', 'Low'].map((level) => (
                    <button
                      key={level}
                      type="button"
                      className={`cc-filter-tab${priorityFilter === level ? ' active' : ''}`}
                      onClick={() => setPriorityFilter(level)}
                    >
                      {level}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Area-Wise Forecast Table */}
      <div className="cc-card">
        <div className="cc-card-header">
          <h2 className="h6 fw-semibold mb-0">Area-Wise Cleaning Forecasts</h2>
          <span className="text-secondary small cc-tabular">
            {filteredAreas.length} areas
          </span>
        </div>
        <div className="cc-card-body p-0">
          {filteredAreas.length > 0 ? (
            <div className="table-responsive">
              <table className="table cc-table table-hover">
                <thead>
                  <tr>
                    <th>Area ID</th>
                    <th>Area Name</th>
                    <th>7-Day Outlook</th>
                    <th>Cleaning Priority</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredAreas.map((area) => (
                    <tr key={area.areaId}>
                      <td className="cc-mono">{area.areaId}</td>
                      <td className="fw-medium">{area.areaName}</td>
                      <td>{area.outlook}</td>
                      <td>{area.priority}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState
              icon={CalendarDays}
              title="No area-wise forecasts available"
              description={forecastState.message}
            />
          )}
        </div>
      </div>
    </div>
  );
}
