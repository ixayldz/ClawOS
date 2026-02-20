import http from "k6/http";
import { check, sleep } from "k6";

export const options = {
  scenarios: {
    steady_load: {
      executor: "constant-vus",
      vus: Number(__ENV.K6_VUS || 20),
      duration: __ENV.K6_DURATION || "60s"
    }
  },
  thresholds: {
    http_req_failed: ["rate<0.01"],
    http_req_duration: ["p(95)<1500"]
  }
};

const baseUrl = __ENV.TARGET_URL || "http://127.0.0.1:18789";
const authToken = __ENV.AUTH_TOKEN || "";
const csrfToken = __ENV.CSRF_TOKEN || "change-me";

export default function () {
  const payload = JSON.stringify({
    channel: "webchat",
    content: `load-check-${__VU}-${__ITER}`
  });

  const headers = {
    "content-type": "application/json",
    "x-csrf-token": csrfToken
  };
  if (authToken) {
    headers.authorization = `Bearer ${authToken}`;
  }

  const response = http.post(`${baseUrl}/api/v1/messages`, payload, {
    headers
  });

  check(response, {
    "status is accepted or denied by policy": (r) =>
      r.status === 202 || r.status === 403 || r.status === 401
  });

  sleep(0.1);
}
