export function shutdownServer(server, database) {
  return new Promise((resolve, reject) => {
    server.close((serverError) => {
      let closeError = serverError;
      try {
        database.close();
      } catch (databaseError) {
        if (!closeError) closeError = databaseError;
      }

      if (closeError) {
        reject(closeError);
        return;
      }
      resolve();
    });
    server.closeIdleConnections();
  });
}
