// Who is logged in. The backend decides: this only remembers its last answer.
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import * as api from "./api.js";
import { t } from "../i18n/index.js";

const AuthContext = createContext(null);
export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(undefined); // undefined: not known yet, null: nobody
  const [message, setMessage] = useState("");

  const check = useCallback(async () => {
    try {
      setUser((await api.getMe()).user);
      setMessage("");
    } catch (problem) {
      setUser(null);
      setMessage(problem.message);
    }
  }, []);

  useEffect(() => {
    api.onLoginEnded(() => {
      setUser(null);
      setMessage(t("loginNeeded"));
    });
    check();
  }, [check]);

  const login = async (details) => {
    setUser((await api.login(details)).user);
    setMessage("");
  };
  const logout = async () => {
    await api.logout().catch(() => {});
    await check(); // still logged in if the backend could not be reached
  };

  return <AuthContext.Provider value={{ user, message, login, logout }}>{children}</AuthContext.Provider>;
}
