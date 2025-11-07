@echo off
echo ================================
echo Lambda Function Packaging Script
echo ================================
echo.

:: 检查必要文件是否存在
if not exist "index.js" (
    echo Error: index.js not found!
    pause
    exit /b 1
)

:: 创建临时打包目录
echo Step 1: Creating packaging directory...
if exist "lambda-package" rmdir /s /q "lambda-package"
mkdir "lambda-package"

:: 复制主要文件
echo Step 2: Copying main files...
copy "index.js" "lambda-package\"
copy "package.json" "lambda-package\" 2>nul || (
    echo Warning: package.json not found, creating basic one...
    echo {
    echo   "name": "ai-rent-bill-lambda",
    echo   "version": "1.0.0",
    echo   "type": "module",
    echo   "description": "AI Rent Bill Lambda Function",
    echo   "main": "index.js",
    echo   "dependencies": {
    echo     "@aws-sdk/client-s3": "^3.0.0",
    echo     "@aws-sdk/client-dynamodb": "^3.0.0",
    echo     "@aws-sdk/lib-dynamodb": "^3.0.0",
    echo     "@aws-sdk/s3-request-presigner": "^3.0.0",
    echo     "jsonwebtoken": "^9.0.0",
    echo     "jwks-rsa": "^3.0.0"
    echo   }
    echo } > "lambda-package\package.json"
)

:: 安装依赖 (如果有 node_modules)
if exist "node_modules" (
    echo Step 3: Copying node_modules...
    xcopy "node_modules" "lambda-package\node_modules" /E /I /Q
) else (
    echo Step 3: Installing dependencies...
    cd "lambda-package"
    npm install --production --no-optional
    cd ..
)

:: 创建 ZIP 文件
echo Step 4: Creating ZIP file...
cd "lambda-package"

:: 使用 PowerShell 创建 ZIP (Windows 内置方法)
powershell -command "Compress-Archive -Path '.\*' -DestinationPath '..\ai-rent-bill-lambda.zip' -Force"

cd ..

:: 清理临时目录
echo Step 5: Cleaning up...
rmdir /s /q "lambda-package"

:: 显示结果
echo.
echo ================================
echo Packaging Complete!
echo ================================
echo.
echo ZIP file created: ai-rent-bill-lambda.zip
for %%F in ("ai-rent-bill-lambda.zip") do echo File size: %%~zF bytes

echo.
echo Upload this ZIP file to AWS Lambda:
echo 1. Open AWS Lambda Console
echo 2. Select your function
echo 3. Go to 'Code' tab
echo 4. Click 'Upload from' -> '.zip file'
echo 5. Select ai-rent-bill-lambda.zip
echo.

:: 显示环境变量提醒
echo ================================
echo Important Environment Variables
echo ================================
echo.
echo Make sure to set these in Lambda:
echo - AZURE_TENANT_ID: 003eb209-7464-4ea7-a971-ae1d22b94ab4
echo - AZURE_CLIENT_ID: 8c56364f-3e6a-46a9-8c9f-6b1b9c0418ff
echo - JWT_ENABLED: true (optional, defaults to true)
echo.

pause
