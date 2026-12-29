import React from 'react';
import mockRequests from '../mocks/mockRequests';
import mockServices from '../mocks/mockServices';
import { config } from '../config';

function useMockInterface() {
    const I = {} as Record<string, any>;

    I.config = config;

    // ?mock_mode=<mode> previews a specific authenticated console screen
    // (e.g. ?mock=1&mock_mode=analytics) without a node — sets auth + the
    // initial mode. Absent → the default mock (signed-out, contracts).
    const mockMode = new URLSearchParams(window.location.search).get("mock_mode");

    [I.theme, I.setTheme] = React.useState("dark");
    [I.logo, I.setLogo] = React.useState(config.REACT_APP_LOGO_DARK);
    [I.menuCollapsed, I.setMenuCollapsed] = React.useState(true);
    [I.mode, I._setMode] = React.useState(mockMode || "contracts");
    [I.search, I.setSearch] = React.useState("");

    [I.services, I.setServices] = React.useState(mockServices);
    [I.requests, I.setRequests] = React.useState(mockRequests);
    [I.phone, I.setPhone] = React.useState("13472092325");
    [I.contact, I.setContact] = React.useState("13472092325");

    [I.recoveryStep, I._setRecoveryStep] = React.useState("contact");
    [I.recoveryContact, I.setRecoveryContact] = React.useState("13472092325");
    [I.recoveryVerifyToken, I.setRecoveryVerifyToken] = React.useState("");
    [I.recoveryAccounts, I.setRecoveryAccounts] = React.useState<any[]>([]);

    [I.auth, I.setAuth] = React.useState(!!mockMode);
    [I.isAdmin, I.setIsAdmin] = React.useState(true);
    [I.verified, I.setVerified] = React.useState(false);
    [I.status, I.setStatus] = React.useState<string | null>(null);
    [I.pendingACRs, I.setPendingACRs] = React.useState<any[]>([]);
    [I.accountReadGeneration] = React.useState(0);

    I.wapi = { signOut: () => { }, readToken: () => ({ username: 'creator', provider: 'api.localhost' }) };
    I.wapiAuth = {};
    I.v3 = {
        state: { token: 'mock-token', apiOrigin: 'http://api.localhost:8080' },
        readToken: () => (I.auth ? { username: 'creator', provider: 'api.localhost' } : null),
    };
    I.ownAccountRead = function () {
        const g = I.accountReadGeneration;
        return () => I.auth && g === I.accountReadGeneration;
    };

    I.verificationChange = function (value: string) {
        if (value.length === 6) I.setVerified(true)
    }

    I.changePhoneNumber = function () {
        I.setVerified(false)
    }

    I.setMode = function (mode: string) {
        I.setMenuCollapsed(true);
        I.setSearch("")
        I._setMode(mode);
    }

    I.toggleMenuCollapsed = function () {
        I.setMenuCollapsed(!I.menuCollapsed)
    }

    I.toggleTheme = function () {
        if (I.theme == "dark") {
            I.setTheme("light")
            I.setLogo(I.config.REACT_APP_LOGO_LIGHT)
        }
        else {
            I.setTheme("dark")
            I.setLogo(I.config.REACT_APP_LOGO_DARK)
        }
    }

    I.runSearch = function (value: string) {
        I.setSearch(value ?? "");
    }

    I.checkAdmin = function () {
        I.setIsAdmin(true);
    }

    I.oauthClientLookup = async (clientId: string) => ({
        client_id: clientId, client_name: 'Muse', redirect_uris: ['https://muse.example.com/callback'],
    });
    I.oauthAuthorize = async () => ({ redirect_to: '/?mock=1' });

    I.isAuthenticated = function () {
        return I.auth
    }

    I.login = function () {
        I.setAuth(true);
        I.setMode("contracts");
    }

    I.logout = function () {
        I.setAuth(false);
        I.setMode("login");
    }

    I.setRecoveryStep = function (step: string) {
        I._setRecoveryStep(step);
    }

    I.recoverRequest = function (contact: string) {
        I.setRecoveryContact(contact);
        I.setRecoveryStep("code");
        I.setStatus("Code sent — check your phone.");
    }

    I.recoverVerify = function (_contact: string, _code: string) {
        I.setRecoveryVerifyToken("mock-verify-token");
        I.setRecoveryAccounts([{ username: "creator", email: "creator@example.com" }]);
        I.setRecoveryStep("pick");
        I.setStatus(null);
    }

    I.recoverComplete = function (_username: string, _newPassword?: string) {
        I.setAuth(true);
        I.setMode("contracts");
    }

    I.signup = function () {
        I.setAuth(true);
        I.setMode("contracts");
    }

    I.isVerified = function () {
        return I.verified;
    }

    I.hasRecoveryContact = function () {
        return !!(I.verified || (I.phone && I.phone.trim().length >= 7));
    }

    // Mirror the real interface: ACR-based pending list.
    I.approveACR = function (acr: any) {
        I.setStatus("Mock: ACR approved");
        I.removePendingACR(acr);
    }
    I.removePendingACR = function (acr: any) {
        I.setPendingACRs((prev: any[]) => prev.filter((a: any) => a !== acr));
    }
    I.denyACR = function (acr: any) {
        I.setStatus("Mock: ACR denied");
        I.removePendingACR(acr);
    }
    I.approveAll = function () {
        I.setPendingACRs([]);
        I.sendToken();
    }
    I.sendToken = function () { }
    I.deleteService = function () { I.setStatus("Mock: service deleted"); }
    I.wipeServiceData = function () { I.setStatus("Mock: data wiped"); }
    I.sendCode = function () { I.setStatus("Mock: code sent"); }
    I.verifyCode = function () { I.setVerified(true); I.setStatus("Mock: verified"); }
    I.changePassword = function () { I.setStatus("Mock: password changed"); }
    I.manageBusiness = function () { }
    I.businessLogin = function () { }
    I.initAuthenticator = function () { }
    I.servicesLoad = function () { }

    return I;
}

export default useMockInterface;