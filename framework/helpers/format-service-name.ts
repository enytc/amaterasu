export const formatToServicePath = (serviceName: string): string => {
  return serviceName.replace(/\./g, '/');
};

export const formatToServiceName = (serviceName: string): string => {
  return serviceName.replace(/\//g, '.');
};
