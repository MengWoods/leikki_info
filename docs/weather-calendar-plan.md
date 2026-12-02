# Weather display plan for the event calendar

The calendar uses one forecast for the Helsinki region, shared by Espoo, Helsinki, and Vantaa. The selected date controls the forecast shown. The date tabs show the weekday, date, and activity count.

## Selected-day layout

Above 720 px, a compact bordered block sits beside the date on the left. The activity count stays at the right edge of the heading.

```text
Thursday 3 December   [ Rain · 1 … 5 °C ]   160 activities
```

At 720 px and below, the forecast moves beneath the date and activity count. It becomes a full-width card before the first activity, with a larger icon and a single line of weather information.

## Forecast and availability

The calendar requests up to 16 Finnish calendar dates from [Open-Meteo](https://open-meteo.com/en/docs), using central Helsinki as the forecast point. Each forecast includes a condition and temperature range. The card is omitted when the selected date has no forecast or the request fails.

## Preview

Open the calendar with `?weather-preview=1` for sample rain, snow, and cloud forecasts on the first three visible dates. Resize the browser across 720 px to compare the layouts, and visit a later date to see the heading without a forecast.
