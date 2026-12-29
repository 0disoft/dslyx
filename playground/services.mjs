const unsupported = (service) => {
  throw Error(
    service +
      " 서비스는 미리보기에서 지원하지 않습니다. 실제 DSH에서 서비스 주입과 권한을 확인하세요.",
  );
};
export const guard = (api, prefix = "") =>
  new Proxy(api, {
    get(target, key) {
      if (typeof key === "string" && !(key in target)) unsupported(prefix + key);
      return target[key];
    },
  });
