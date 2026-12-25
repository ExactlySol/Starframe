[← Back to Starframe](README.md)

# Connect Starframe to YouTube

Upload clips directly from Starframe and choose the channel they go to. **Signing in won’t upload a video.**

Open **Settings → Sharing & integrations**, turn on **Enable native YouTube**, then choose **Connect YouTube**. If another channel is connected, choose **Add YouTube channel**.

> [!TIP]
> Already set this up on this PC? Choose **Reconnect with saved Google setup** if available, then [check the channel](#check-your-channel). If you already have the desktop client JSON, skip to [step 7](#7-connect-your-channel).
> You may need to correct after every update!

Starframe opens Google in your browser. After each step, return to Starframe and click **Next**. Keep the **same Google Cloud project** selected throughout. The screenshots use sample names and files.

## 1. Create a project

Choose [**Open Google Cloud**](https://console.cloud.google.com/projectcreate). Sign in with the Google account you use for YouTube. Name the project **Starframe**, leave the suggested project ID alone, then click **Create**. Select it in the project menu at the top.

<img src="docs/youtube/1.png" width="490" alt="Step 1 in Starframe showing Open Google Cloud and Next">
<img src="docs/youtube/1-1.png" width="490" alt="Step 1 in Google Cloud">

## 2. Enable YouTube uploads

Click [**Open YouTube Data API v3**](https://console.cloud.google.com/apis/library/youtube.googleapis.com). Check the project name at the top of the browser and click **Enable**. If you already see **Manage**, move on.

<img src="docs/youtube/2.png" width="490" alt="Step 2 with the Open YouTube Data API v3 button">
<img src="docs/youtube/2-1.png" width="490" alt="Step 2 with allowing the YouTube Data API v3">
## 3. Set up Google sign-in

Open **Branding → Get started**. Enter **Starframe** as the app name. Pick your support email, choose **External** for a personal Gmail account, add your contact email, and finish setup. If the project is already set up, continue to **Audience**.

<img src="docs/youtube/3.png" width="490" alt="Step 3 explaining the Google sign-in setup">
<img src="docs/youtube/3-1.png" width="490" alt="Step 3 Adding email ">
## 4. Add yourself as a test user

On **Audience**, find **Test users → Add users**. Enter your Google account email, click **Save**, and check that it appears in the list.

**Two channels on one Gmail?** Add the email that manages the channel, even if the channel has a different name. You’ll choose the channel during sign-in. [Google’s Brand Account and testing instructions](https://support.google.com/cloud/answer/15549945?hl=en)

<img src="docs/youtube/4.png" width="490" alt="Step 4 showing where to open Audience to add a test user">
<img src="docs/youtube/4-1.png" width="490" alt="Step 4 showing where to add a test user">

## 5. Add both permissions

Click **Copy upload and channel permissions**, then **Open Data Access**. Choose **Add or remove scopes**, scroll to **Manually add scopes**, and paste both lines.

```
https://www.googleapis.com/auth/youtube.upload
https://www.googleapis.com/auth/youtube.readonly
```

Click **Add to table → Update → Save**. If Google says a scope is invalid, check that each line starts with **https://**. Starframe uses these permissions to upload your selected video and check which channel is connected. [Google’s YouTube authorization guide](https://developers.google.com/youtube/v3/guides/authentication)

<img src="docs/youtube/5.png" width="490" alt="Step 5 with the Copy upload and channel permissions and Open Data Access buttons">
<img src="docs/youtube/5-1.png" width="490" alt="Step 5 with the Copy upload and channel permissions and Open Data Access buttons">

## 6. Download the desktop client

Choose **Open Credentials → Create credentials → OAuth client ID**. If Google opens the **Clients** page instead, click **Create client**. Select **Desktop app**, name it **Starframe**, and click **Create**. Download the JSON file to **Downloads** before closing the window. [Google’s desktop client instructions](https://developers.google.com/workspace/guides/create-credentials#desktop-app)

> [!IMPORTANT]
> Keep the JSON file private. Never post it in a GitHub issue, screenshot, or chat. An API key or a web client won’t work here.
> This file can be deleted after connecting

<img src="docs/youtube/6.png" width="490" alt="Step 6 showing how to create a Desktop app client and download the JSON">
<img src="docs/youtube/6-1.png" width="490" alt="Step 6 showing how to create a Desktop app client and download the JSON">
<img src="docs/youtube/6-2.png" width="490" alt="Step 6 showing how to create a Desktop app client and download the JSON">
<img src="docs/youtube/6-3.png" width="490" alt="Step 6 showing how to create a Desktop app client and download the JSON">
## 7. Connect your channel

Choose **Find download**. If you saved the file elsewhere, click **Choose JSON**. Check the project name, then select **Sign in with Google**.

Choose the Gmail you added in step 4. If Google lists multiple channels, pick the one you want. Review the requested permissions and allow both if you agree. Return to Starframe when Google finishes.

<img src="docs/youtube/7.png" width="490" alt="Step 7 with a sample desktop client selected and Sign in with Google highlighted">

## Check your channel

In **Settings → Sharing & integrations**, check the channel name and ID. Use **Use channel** to switch the preferred destination. If you see the wrong channel, stop here and reconnect.

Open **Share** on a clip. The destination appears above the upload buttons. The example below uses a demo account.

<img src="docs/youtube/share.png" width="490" alt="Share menu showing the channel name and ID above private and unlisted upload buttons">

**YouTube upload options** lets you review the title, thumbnail, channel, and visibility before sending. **Upload privately** and **Upload unlisted** queue the file immediately. Anyone with an unlisted link can watch it. To share an edit, export it first and share the new file.

## Stuck?

| What you see | What to check |
| --- | --- |
| **Access blocked** | Expand **Using a Brand Account or seeing Access blocked?** in step 7. Use the project-specific links to check the test email and both permissions. |
| **Google hasn’t verified this app** | Check the project and account. Only proceed if you recognize the app you set up and understand the requested access. |
| **Wrong channel** | Compare the channel ID as well as the name. A Brand Account name can differ from the YouTube channel name. |
| **Asked to sign in again** | Google can expire access after seven days while a project is in Testing. Use **Reconnect with saved Google setup**. [Google’s testing limits](https://support.google.com/cloud/answer/15549945?hl=en) |
| **Only ShareX appears** | Turn off offline mode, enable native YouTube, and set **Preferred provider** to **Ask every time**. |

[Back to Starframe](README.md) · [More help](GUIDE.md)
