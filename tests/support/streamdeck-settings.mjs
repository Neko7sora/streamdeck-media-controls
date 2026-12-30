// Both integrations use the same SDK settings and logging surface.
export function settingsSdk(driver) {
  const log = message => driver.logs.push(message);
  return {
    settings: {
      getGlobalSettings: () => driver.read(),
      setGlobalSettings: value => driver.write(value),
      onDidReceiveGlobalSettings(callback) {
        driver.receive = callback;
        return {dispose() {driver.disposed = true;}};
      },
    },
    logger: {info: log, warn: log, error: log},
  };
}
