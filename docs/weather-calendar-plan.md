# Weather display plan for the event calendar

The calendar uses one forecast for the Helsinki region, shared by Espoo, Helsinki, and Vantaa. The selected date controls the forecast shown. The date tabs show the weekday, date, and activity count.

## Selected-day layout

Above 1040 px, a compact bordered block sits beside the date on the left. The activity count stays at the right edge of the heading.

```text
Thursday 3 December   [ Helsinki region · Rain · 1 … 5 °C · Precipitation chance 80% · Gusts 9 m/s ]   160 activities
```

At 1040 px and below, the forecast moves beneath the date and activity count. It becomes a full-width card before the first activity, with a larger icon and room for the metrics to wrap.

## Forecast and availability

The calendar requests three Finnish calendar dates from [Open-Meteo](https://open-meteo.com/en/docs), using central Helsinki as the forecast point. Each forecast includes a condition and temperature range. The card also shows precipitation chance and peak gusts when those values are available. The card is omitted when the selected date has no forecast or the request fails.

## Preview

Open the calendar with `?weather-preview=1` for sample rain, snow, and wind forecasts on the first three visible dates. Resize the browser across 1040 px to compare the layouts, and visit a later date to see the heading without a forecast.
