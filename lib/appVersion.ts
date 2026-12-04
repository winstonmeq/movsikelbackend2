export function minimumBuild(app: 'passenger' | 'driver') {
  const value=Number(process.env[app === 'passenger' ? 'PASSENGER_MIN_BUILD' : 'DRIVER_MIN_BUILD'] ?? 0);
  if(!Number.isSafeInteger(value) || value < 0 || value > 2100000000) throw new Error('Invalid minimum build configuration');
  return value;
}
