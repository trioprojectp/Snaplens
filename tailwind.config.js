/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        accent: {
          50: "#eef6ff",
          100: "#d9eaff",
          400: "#4da3ff",
          500: "#2580f7",
          600: "#1763d4",
        },
      },
      boxShadow: {
        donut: "0 20px 60px -12px rgba(15, 23, 42, 0.45), 0 0 0 1px rgba(255, 255, 255, 0.14)",
        glass: "0 10px 32px rgba(15, 23, 42, 0.18), 0 0 0 1px rgba(255, 255, 255, 0.12)",
      },
    },
  },
  plugins: [],
};
