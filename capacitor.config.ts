import type {CapacitorConfig} from "@capacitor/cli";

const config: CapacitorConfig = {
	appId: "com.desukab.visualeditor",
	appName: "Visual Editor",
	webDir: "dist",
	server: {
		androidScheme: "https",
	},
	android: {
		allowMixedContent: false,
	},
	plugins: {
		SplashScreen: {
			launchShowDuration: 800,
			launchAutoHide: true,
			backgroundColor: "#101116",
			showSpinner: false,
		},
	},
};

export default config;
