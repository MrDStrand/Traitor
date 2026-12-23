# Secret Traitor

A single-room game for 4–30 players. Six or more gives both sides a better chance. Use a voice call or meet in person for public discussion. Anyone with the URL can see the public board and join while the lobby is open.

## Run

Use Node 22 or later. Run `npm ci`, then `npm test`. Set HOST_KEY to a long random secret in the server environment and run `npm start`. Open http://localhost:3000 in separate browser sessions. Never commit the key.

## Render

Push the contents of this folder to the root of a dedicated GitHub repository on main. In Render create a Blueprint from that repository using render.yaml. Supply HOST_KEY privately when prompted. Alternatively create one Node web service using `npm ci --omit=dev`, `npm start`, and health check /health. Keep one instance and enable automatic deployment from main. Verify /health returns ok and test joining from two browsers.

## Play

Unlock Game Master on the main screen. The host can join as a player or stay outside the game. Confirm the roster and start. Only connected players are included. The server assigns two random traitors. Living traitors can chat throughout play and must agree on one Loyalist at night. A lone traitor chooses alone.

At council, select a suspect. Click again to withdraw or choose someone else to switch. More than half of all living players must agree. The deciding vote takes effect immediately. Open a council entry to see the final ballot. Excluded players can watch. Removing both traitors wins for Loyalists, otherwise the final two win for the traitor side.

There is no timer or automatic tie resolution. A deadlock or an absent traitor can stall play. Refresh the same tab to reconnect. Closing it can lose the seat. The Game Master can reset the whole match and keep connected players. Matches live in memory and disappear on restart or deployment. Use a trusted group. Display names are not verified accounts.

## Avatars

Select **Change avatar** beside your seat after joining. Choose from 27 masquerade portraits and 28 goofy cartoons, including after exclusion. Dimmed portraits belong to other players. The server keeps your name, role and vote unchanged. Your avatar stays with the same seat through refreshes and game resets.

## Public shout-outs

Use the public field below your avatar to send a message of up to 25 characters. Everyone watching can see it for five seconds. Each player can have one bubble at a time. Excluded players can shout again once the game ends. Use private chat for secret plans.

## Language

Unlock Game Master and select **English** or **Svenska** in the header. The setting applies immediately to all players and spectators, including new connections. It survives game resets and defaults to English after the server restarts. Player names, chat and shout-outs stay in their original language.
