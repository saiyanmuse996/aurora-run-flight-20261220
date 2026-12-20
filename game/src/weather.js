// Layered dawn weather: steady easterly crosswind plus two gust bands and
// a slow veer, so final approach is never quite the same twice. Storm
// Rescue multiplies the whole field. Pure function of time — deterministic
// for screenshot scenes.
export function crosswind(t, missionWind = 1) {
  const veer = Math.sin(t * 0.11) * 0.6;
  const gust = Math.sin(t * 0.7) * 1.1 + Math.sin(t * 1.9 + 1.3) * 0.45;
  const kt = (1.6 + veer + gust) * missionWind;
  return { kt, label: kt > 6 ? 'GUSTING' : kt > 3 ? 'CROSSWIND' : 'LIGHT AIR' };
}
export function windsockAngle(t, missionWind = 1) {
  return Math.atan2(crosswind(t, missionWind).kt, 8);
}
