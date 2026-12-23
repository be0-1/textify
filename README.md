<img src="./icon/Textify_Icon_02_320x320_round.png" width="80" height="80" alt="Textify 앱 아이콘">

# Textify

Textify는 **Markdown을 본문에서 바로 미리 볼 수 있는 Windows 텍스트 편집기**입니다. 앱을 열면 바로 쓸 수 있고, 메모나 회의록을 일반 `.txt` 파일로 저장할 수 있습니다.

[최신 Windows x64 설치 파일 받기](https://github.com/BE0X01/Textify/releases/latest)

![제목, 체크리스트, 번호 목록과 인용이 본문에 렌더링된 Textify 다크 모드](docs/screenshots/editor-markdown-dark.png)

## 주요 기능

| 기능 | 사용 방법 |
| --- | --- |
| **메모장 모드** | 환경 설정 → 모양에서 켜면 링크와 Markdown 기호를 일반 텍스트로 편집합니다. |
| **본문 Markdown 미리보기** | 제목, 강조, 인용, 목록을 작성하는 자리에서 확인할 수 있습니다. 미리보기에서 할 일 체크박스를 직접 눌러 상태를 바꿀 수 있고, 상태표시줄이나 `Ctrl+Shift+M`으로 원문을 표시할 수 있습니다. |
| **탭으로 문서 관리** | 탭 옆 **+**로 바로 쓰기 시작합니다. 실행 중에 외부에서 연 파일도 같은 창의 탭으로 열립니다. |
| **편집·저장** | `Ctrl+S`로 저장, `Ctrl+Shift+S`로 다른 이름으로 저장, `Ctrl+F`로 찾기 및 바꾸기를 사용합니다. 새 문서의 기본 저장 폴더와 날짜를 넣은 파일명 형식도 설정할 수 있습니다. |
| **상태표시줄** | 파일 경로, 글자 수, 총 줄 수, 커서 위치, 확대율, 줄바꿈 형식, 인코딩과 들여쓰기를 확인합니다. 새 문서는 LF로 시작하고, 기존 CRLF 문서는 열었을 때 형식을 유지합니다. 줄바꿈 형식과 들여쓰기는 상태표시줄에서 변경할 수 있습니다. |
| **테마와 글꼴** | **☰ → 보기 → 테마 변경**에서 라이트·다크·시스템 테마를 선택합니다. 환경설정에서 프로그램 글꼴과 본문 글꼴을 따로 고르고, 줄 번호와 Markdown 표시를 각각 켜거나 끌 수 있습니다. |
| **사용자 CSS** | `Ctrl+Shift+E`로 앱 안의 CSS 편집기를 엽니다. 본문 영역의 색상, 글꼴, 줄 간격과 여백을 바꿀 수 있고, 색상 코드 옆의 칩을 누르면 색상 선택기가 열립니다. |
| **종료 동작과 키 입력 소리** | 종료할 때 저장 여부를 묻거나 저장하지 않은 변경 사항이 있는 탭만 다음 실행에 복원하도록 설정합니다. 키 입력 소리는 선택 사항이며 볼륨은 0~150%로 조절할 수 있습니다. |

## 라이트 테마에서 원문 보기

![라이트 테마에서 Markdown 기호가 보이는 같은 작업 메모](docs/screenshots/editor-source-light.png)

## 환경설정

**☰ → 설정 → 환경 설정** 또는 `Ctrl+,`로 엽니다. 일반 탭에서 키 입력 소리와 종료 동작을 설정하고, 변경 사항은 **저장 및 닫기**로 적용합니다.

### 일반

![Textify 환경설정 일반 탭의 키 입력 소리, 볼륨 및 종료 동작](docs/screenshots/preferences-general.png)

### 모양

![테마, 프로그램·편집기 글꼴, 줄 번호와 Markdown 표시를 선택하는 모양 설정](docs/screenshots/preferences-appearance.png)

### 사용자 CSS

![줄바꿈과 색상 칩을 지원하는 사용자 CSS 편집기](docs/screenshots/preferences-custom-css.png)

## 사용자 CSS 테마 예시

같은 문서에 배경색, 강조색, 글꼴과 여백을 다르게 적용했습니다. **환경설정 → 모양**에서 프로그램 테마와 글꼴을 고르고, **사용자 CSS**에서 본문 색상과 레이아웃을 조정할 수 있습니다.

### 종이빛 세피아

따뜻한 종이색에 영문은 Georgia, 한글은 바탕을 사용했습니다. 줄 번호와 Markdown 표시를 숨기고 본문 폭을 좁혔습니다.

![세피아 배경, 바탕과 Georgia 글꼴, 가운데로 모인 본문](docs/screenshots/theme-paper-sepia.png)

### 미드나이트 블루

짙은 남색 바탕에 하늘색 강조색을 사용했습니다. 영문과 숫자는 Cascadia Mono로 표시하고, 줄 번호와 Markdown 표시를 모두 켰습니다.

![짙은 남색 배경, Cascadia Mono 글꼴, 줄 번호와 Markdown 표시](docs/screenshots/theme-midnight-blue.png)

### 포레스트 그린

옅은 녹색 배경과 짙은 초록색 제목에 맑은 고딕을 적용했습니다. 줄 번호를 남기고 본문에 넉넉한 여백을 두었습니다.

![옅은 녹색 배경, 맑은 고딕 글꼴, 줄 번호가 표시된 본문](docs/screenshots/theme-forest-green.png)

## 설치와 업데이트

1. [GitHub Releases](https://github.com/BE0X01/Textify/releases/latest)에서 `Textify-Setup-<버전>.exe`를 받습니다.
2. 설치 파일을 실행합니다. 기본 설치 위치는 `C:\Program Files\Textify`이며 설치 중 변경할 수 있습니다.
3. **☰ → 도움말 → 업데이트 확인**에서 새 버전을 확인하고 설치 파일을 받을 수 있습니다. 업데이트 후에도 `%APPDATA%\Textify`에 저장된 사용자 설정과 CSS는 유지됩니다.

## 개발

Node.js 22 이상과 npm을 사용합니다.

```powershell
npm ci
npm start
npm run package:win
```

## 라이선스

앱 소스는 [MIT 라이선스](LICENSE)로 제공됩니다. 타건음 출처와 라이선스는 [음원 고지](src/typing-sound-NOTICE.txt)에, 외부 라이브러리 고지는 설치 폴더의 `THIRD-PARTY-NOTICES.txt`에 있습니다.
